import { createHash, randomUUID } from 'node:crypto';

const REQUEST_TIMEOUT_MS = 15_000;
const ADMIN_CACHE_TTL_MS = 45_000;
const MAX_ADMIN_CACHE_ENTRIES = 64;
const READ_CACHE_TTL_MS = 10_000;
const MAX_READ_CACHE_ENTRIES = 64;
const INT_RATE_WINDOW_MS = 60_000;
const INT_RATE_MAX = 90;
const SHOPIFY_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const SHOPIFY_API_VERSION_RE = /^\d{4}-\d{2}$/;
const SHOPIFY_PRODUCT_GID_RE = /^gid:\/\/shopify\/Product\/\d+$/;
const SHOPIFY_VARIANT_GID_RE = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
const SHOPIFY_INVENTORY_ITEM_GID_RE = /^gid:\/\/shopify\/InventoryItem\/\d+$/;
const SHOPIFY_LOCATION_GID_RE = /^gid:\/\/shopify\/Location\/\d+$/;
const SHOPIFY_ORDER_GID_RE = /^gid:\/\/shopify\/Order\/\d+$/;
const ALLOWED_PRODUCT_STATUSES = new Set(['ACTIVE', 'DRAFT', 'ARCHIVED']);
const DEFAULT_SHOPIFY_API_VERSION = '2026-10';
const DEFAULT_B2B_API_BASE_URL = 'https://mahalaxmimanufacturer.com/api/erp';
const B2B_HOST_RE = /^(?:[a-z0-9-]+\.)?mahalaxmimanufacturer\.com$/i;
const B2B_ORDER_STATUSES = new Set([
  'PLACED', 'MILL_PROCESSING', 'PACKED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED',
]);
const B2B_PAYMENT_STATUSES = new Set([
  'PAID', 'PENDING', 'REFUNDED', 'CREDIT_APPROVED',
]);

const ALLOWED_ACTIONS = new Set([
  'getStatus',
  'testShopify',
  'listShopifyOrders',
  'listShopifyProducts',
  'updateShopifyProduct',
  'setShopifyInventory',
  'fulfillShopifyOrder',
  'testB2b',
  'listB2bOrders',
  'updateB2bOrderStatus',
  'listB2bProducts',
  'updateB2bStock',
  'listB2bRfqs',
]);

// Short-lived in-memory cache for Dev Dashboard client_credentials tokens (per warm instance).
let cachedShopifyToken = {
  domain: '',
  token: '',
  expiresAt: 0,
};

// Short-lived cache keyed strictly by SHA-256 hash of bearer token (never stores raw tokens).
const adminSessionCache = new Map();
// Short-lived read response cache + in-flight deduplication (cleared automatically on writes).
const readResponseCache = new Map();
const inFlightReads = new Map();
const intRateStore = new Map();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST for integration requests.' });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: 'Cross-origin integration requests are not allowed.' });
  }
  if (isRateLimited(intRateStore, getClientRateKey(req), INT_RATE_MAX, INT_RATE_WINDOW_MS)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many integration requests. Please wait a moment and retry.' });
  }

  const erpConfig = getErpServerConfig();
  if (!erpConfig) {
    return res.status(503).json({
      error: 'ERP backend is not configured. Set GAS_API_URL and ERP_PROXY_TOKEN on the server.',
      code: 'PENDING_CONFIGURATION',
    });
  }

  const accessToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!accessToken || accessToken.length > 4096) {
    return res.status(401).json({ error: 'Sign in with an active Administrator ERP account.' });
  }

  const action = String(req.body?.action || '').trim();
  if (!ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ error: 'Unsupported integration action.' });
  }

  // Strictly verify ADMIN role server-side via Apps Script before exposing status or calling any marketplace API.
  let adminCheck;
  try {
    adminCheck = await verifyAdminSession(erpConfig, accessToken);
  } catch (error) {
    const status = error?.code === 'UNAUTHENTICATED' ? 401 : 502;
    return res.status(status).json({
      error: error instanceof Error ? error.message : 'Unable to verify ERP administrator session.',
      code: error?.code || '',
    });
  }
  if (!adminCheck.isAdmin) {
    return res.status(403).json({
      error: 'Administrator access is required to manage or inspect marketplace API integrations.',
      code: 'FORBIDDEN',
    });
  }

  try {
    if (action === 'getStatus') {
      return res.status(200).json({ data: getIntegrationsStatus() });
    }
    if (action === 'testShopify') {
      return res.status(200).json({ data: await testShopifyConnection() });
    }
    if (action === 'listShopifyOrders') {
      const limit = clampLimit(req.body?.limit, 25, 50);
      return res.status(200).json({ data: await cachedRead(`shopify:orders:${limit}`, () => fetchShopifyOrders(limit)) });
    }
    if (action === 'listShopifyProducts') {
      const limit = clampLimit(req.body?.limit, 25, 50);
      return res.status(200).json({ data: await cachedRead(`shopify:products:${limit}`, () => fetchShopifyProducts(limit)) });
    }
    if (action === 'updateShopifyProduct') {
      requireAdminConfirmation(req.body);
      const data = await updateShopifyProduct(req.body, adminCheck.user);
      clearReadCache('shopify:');
      return res.status(200).json({ data });
    }
    if (action === 'setShopifyInventory') {
      requireAdminConfirmation(req.body);
      const data = await setShopifyInventory(req.body, adminCheck.user);
      clearReadCache('shopify:');
      return res.status(200).json({ data });
    }
    if (action === 'fulfillShopifyOrder') {
      requireAdminConfirmation(req.body);
      const data = await fulfillShopifyOrder(req.body, adminCheck.user);
      clearReadCache('shopify:');
      return res.status(200).json({ data });
    }
    if (action === 'testB2b') {
      return res.status(200).json({ data: await testB2bConnection() });
    }
    if (action === 'listB2bOrders') {
      const key = `b2b:orders:${clampLimit(req.body?.limit, 50, 250)}:${clampOffset(req.body?.offset)}:${String(req.body?.status || '')}:${String(req.body?.source || '')}:${String(req.body?.orderNumber || '')}`;
      return res.status(200).json({ data: await cachedRead(key, () => fetchB2bOrders(req.body)) });
    }
    if (action === 'updateB2bOrderStatus') {
      requireAdminConfirmation(req.body);
      const data = await updateB2bOrderStatus(req.body, adminCheck.user);
      clearReadCache('b2b:');
      return res.status(200).json({ data });
    }
    if (action === 'listB2bProducts') {
      const key = `b2b:products:${clampLimit(req.body?.limit, 100, 500)}:${clampOffset(req.body?.offset)}:${String(req.body?.sku || '')}:${Boolean(req.body?.lowStock)}`;
      return res.status(200).json({ data: await cachedRead(key, () => fetchB2bProducts(req.body)) });
    }
    if (action === 'updateB2bStock') {
      requireAdminConfirmation(req.body);
      const data = await updateB2bStock(req.body, adminCheck.user);
      clearReadCache('b2b:');
      return res.status(200).json({ data });
    }
    if (action === 'listB2bRfqs') {
      const key = `b2b:rfqs:${clampLimit(req.body?.limit, 50, 200)}:${clampOffset(req.body?.offset)}`;
      return res.status(200).json({ data: await cachedRead(key, () => fetchB2bRfqs(req.body)) });
    }
    return res.status(400).json({ error: 'Unsupported integration action.' });
  } catch (error) {
    const status = Number(error?.status) >= 400 && Number(error?.status) < 600 ? Number(error.status) : 502;
    console.error('Integration API request failed:', {
      action,
      status,
      code: error?.code || '',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return res.status(status).json({
      error: error instanceof Error ? error.message : 'Marketplace API request failed.',
      code: String(error?.code || 'INTEGRATION_ERROR'),
    });
  }
}

export function getIntegrationsStatus() {
  const shopify = getShopifyConfig({ allowMissing: true });
  const b2b = getB2bConfig({ allowMissing: true });
  return {
    secretStorageMode: 'SERVER_ENV_ONLY',
    updatedAt: new Date().toISOString(),
    channels: [
      {
        id: 'mahalaxmi_b2b',
        name: 'Mahalaxmi B2B',
        configured: Boolean(b2b.configured),
        authMode: b2b.configured ? 'erp_api_key' : 'not_configured',
        storeDomain: b2b.configured ? 'mahalaxmimanufacturer.com' : '',
        apiVersion: 'v1',
        readOnly: false,
        requiredEnvVars: b2b.configured ? [] : ['ERP_API_KEY (min 24 chars)'],
        note: b2b.configured
          ? 'Server-side ERP_API_KEY detected. Live B2B orders, inventory, stock/price updates, and RFQs are ready (also set ERP_API_KEY in Hostinger env).'
          : 'Add ERP_API_KEY (min 24 chars) in Vercel Env Vars (Secret) / frontend/.env.local and Hostinger env.',
      },
      {
        id: 'shopify',
        name: 'Shopify',
        configured: Boolean(shopify.configured),
        authMode: shopify.authMode,
        storeDomain: shopify.configured ? maskDomain(shopify.domain) : '',
        apiVersion: shopify.apiVersion,
        readOnly: false,
        requiredEnvVars: shopify.configured
          ? []
          : ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (or SHOPIFY_ADMIN_ACCESS_TOKEN)'],
        note: shopify.configured
          ? 'Server-side credentials detected. Read & confirmed Admin write actions (products, inventory, fulfillments) are enabled.'
          : 'Add Shopify credentials in server-only Vercel Env Vars or frontend/.env.local (never in Sheets or Git).',
      },
      {
        id: 'amazon',
        name: 'Amazon SP-API',
        configured: hasAllEnv(['AMAZON_SP_CLIENT_ID', 'AMAZON_SP_CLIENT_SECRET', 'AMAZON_SP_REFRESH_TOKEN']),
        authMode: hasAllEnv(['AMAZON_SP_CLIENT_ID', 'AMAZON_SP_CLIENT_SECRET', 'AMAZON_SP_REFRESH_TOKEN']) ? 'lwa_oauth' : 'not_configured',
        storeDomain: '',
        apiVersion: '',
        readOnly: true,
        requiredEnvVars: ['AMAZON_SP_CLIENT_ID', 'AMAZON_SP_CLIENT_SECRET', 'AMAZON_SP_REFRESH_TOKEN', 'AMAZON_SP_MARKETPLACE_ID'],
        note: 'Connector will be activated after Shopify verification and SP-API credentials setup.',
      },
      {
        id: 'flipkart',
        name: 'Flipkart Seller API',
        configured: hasAllEnv(['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET']),
        authMode: hasAllEnv(['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET']) ? 'oauth_client' : 'not_configured',
        storeDomain: '',
        apiVersion: '',
        readOnly: true,
        requiredEnvVars: ['FLIPKART_APP_ID', 'FLIPKART_APP_SECRET'],
        note: 'Connector will be activated after Shopify verification and Flipkart seller credentials setup.',
      },
      {
        id: 'meesho',
        name: 'Meesho Supplier API',
        configured: hasAllEnv(['MEESHO_API_KEY', 'MEESHO_SUPPLIER_ID']),
        authMode: hasAllEnv(['MEESHO_API_KEY', 'MEESHO_SUPPLIER_ID']) ? 'api_key' : 'not_configured',
        storeDomain: '',
        apiVersion: '',
        readOnly: true,
        requiredEnvVars: ['MEESHO_API_KEY', 'MEESHO_SUPPLIER_ID'],
        note: 'Requires approved Meesho API/aggregator credentials on the server.',
      },
    ],
  };
}

function getErpServerConfig() {
  const url = String(process.env.GAS_API_URL || '').trim();
  const proxyToken = String(process.env.ERP_PROXY_TOKEN || '');
  if (!url || proxyToken.length < 32) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !parsed.pathname.endsWith('/exec')) {
      return null;
    }
    return { url: parsed.toString(), proxyToken };
  } catch {
    return null;
  }
}

async function verifyAdminSession(erpConfig, accessToken) {
  const tokenHash = createHash('sha256').update(accessToken).digest('hex');
  const now = Date.now();
  const cached = adminSessionCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const response = await fetchWithTimeout(erpConfig.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({
      proxyToken: erpConfig.proxyToken,
      accessToken,
      action: 'getErpBootstrap',
      args: [],
    }),
    redirect: 'follow',
    cache: 'no-store',
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Apps Script returned an unreadable response while verifying Admin access.');
  }
  if (!response.ok || !parsed.ok) {
    adminSessionCache.delete(tokenHash);
    const err = new Error(parsed?.error || 'ERP session could not be verified.');
    err.code = String(parsed?.code || (response.status === 401 ? 'UNAUTHENTICATED' : 'AUTH_FAILED'));
    throw err;
  }
  const role = String(parsed?.data?.role || '').trim().toUpperCase();
  const result = {
    isAdmin: role === 'ADMIN',
    role,
    user: String(parsed?.data?.user || ''),
  };
  if (adminSessionCache.size >= MAX_ADMIN_CACHE_ENTRIES) {
    const oldestKey = adminSessionCache.keys().next().value;
    if (oldestKey) adminSessionCache.delete(oldestKey);
  }
  adminSessionCache.set(tokenHash, { value: result, expiresAt: now + ADMIN_CACHE_TTL_MS });
  return result;
}

function isSameOriginRequest(req) {
  const fetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = req.headers?.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === String(req.headers?.host || '');
  } catch {
    return false;
  }
}

function getClientRateKey(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || String(req.socket?.remoteAddress || 'unknown');
}

function isRateLimited(store, key, maxRequests, windowMs) {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    if (store.size >= 512) {
      const firstKey = store.keys().next().value;
      if (firstKey) store.delete(firstKey);
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > maxRequests;
}

async function cachedRead(key, loader) {
  const now = Date.now();
  const cached = readResponseCache.get(key);
  if (cached && cached.expiresAt > now) return cached.value;
  const pending = inFlightReads.get(key);
  if (pending) return pending;

  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      if (readResponseCache.size >= MAX_READ_CACHE_ENTRIES) {
        const oldestKey = readResponseCache.keys().next().value;
        if (oldestKey) readResponseCache.delete(oldestKey);
      }
      readResponseCache.set(key, { value, expiresAt: Date.now() + READ_CACHE_TTL_MS });
      return value;
    })
    .finally(() => {
      inFlightReads.delete(key);
    });
  inFlightReads.set(key, promise);
  return promise;
}

function clearReadCache(prefix) {
  for (const key of readResponseCache.keys()) {
    if (key.startsWith(prefix)) readResponseCache.delete(key);
  }
}

function getShopifyConfig({ allowMissing = false } = {}) {
  const rawDomain = String(process.env.SHOPIFY_STORE_DOMAIN || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const staticToken = String(process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim();
  const clientId = String(process.env.SHOPIFY_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.SHOPIFY_CLIENT_SECRET || '').trim();
  const rawVersion = String(process.env.SHOPIFY_API_VERSION || DEFAULT_SHOPIFY_API_VERSION).trim();
  const apiVersion = SHOPIFY_API_VERSION_RE.test(rawVersion) ? rawVersion : DEFAULT_SHOPIFY_API_VERSION;

  const hasClientCreds = Boolean(clientId && clientSecret);
  const authMode = hasClientCreds ? 'client_credentials' : staticToken ? 'static_token' : 'not_configured';
  const domainValid = Boolean(rawDomain && SHOPIFY_DOMAIN_RE.test(rawDomain));
  const configured = domainValid && authMode !== 'not_configured';

  if (!configured && !allowMissing) {
    const message = rawDomain && !domainValid
      ? 'SHOPIFY_STORE_DOMAIN must be a valid *.myshopify.com hostname.'
      : 'Shopify API credentials are not configured on the server. Add SHOPIFY_STORE_DOMAIN and credentials in Vercel Env Vars or frontend/.env.local.';
    const err = new Error(message);
    err.status = 503;
    err.code = 'PENDING_CONFIGURATION';
    throw err;
  }

  return {
    configured,
    domain: domainValid ? rawDomain.toLowerCase() : '',
    apiVersion,
    authMode,
    staticToken,
    clientId,
    clientSecret,
  };
}

async function resolveShopifyAccessToken(config) {
  if (config.authMode === 'static_token') return config.staticToken;
  const now = Date.now();
  if (cachedShopifyToken.domain === config.domain && cachedShopifyToken.token && cachedShopifyToken.expiresAt > now + 60_000) {
    return cachedShopifyToken.token;
  }

  const form = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'client_credentials',
  });
  const response = await fetchWithTimeout(`https://${config.domain}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    cache: 'no-store',
  });
  if (!response.ok) {
    const err = new Error(`Shopify OAuth token exchange failed (HTTP ${response.status}). Check Client ID, Client Secret, and store organization.`);
    err.status = 502;
    err.code = 'SHOPIFY_AUTH_FAILED';
    throw err;
  }
  const payload = await response.json();
  const token = String(payload?.access_token || '').trim();
  if (!token) {
    const err = new Error('Shopify did not return an access token.');
    err.status = 502;
    err.code = 'SHOPIFY_AUTH_FAILED';
    throw err;
  }
  const expiresInSec = Number(payload?.expires_in) || 3600;
  cachedShopifyToken = {
    domain: config.domain,
    token,
    expiresAt: now + Math.max(60, expiresInSec) * 1000,
  };
  return token;
}

async function shopifyGraphQL(query, variables = {}) {
  const config = getShopifyConfig();
  const accessToken = await resolveShopifyAccessToken(config);
  const endpoint = `https://${config.domain}/admin/api/${config.apiVersion}/graphql.json`;
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
    body: JSON.stringify({ query, variables }),
    cache: 'no-store',
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      cachedShopifyToken = { domain: '', token: '', expiresAt: 0 };
    }
    const err = new Error(`Shopify Admin API returned HTTP ${response.status}. Verify API scopes and version (${config.apiVersion}).`);
    err.status = response.status === 401 || response.status === 403 ? 502 : response.status;
    err.code = 'SHOPIFY_API_ERROR';
    throw err;
  }
  const json = await response.json();
  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    const err = new Error(String(json.errors[0]?.message || 'Shopify GraphQL returned an error.'));
    err.status = 502;
    err.code = 'SHOPIFY_GRAPHQL_ERROR';
    throw err;
  }
  return { data: json?.data || {}, config };
}

async function testShopifyConnection() {
  const { data, config } = await shopifyGraphQL(`
    query ErpHealthCheck {
      shop {
        name
        myshopifyDomain
        currencyCode
        plan { displayName }
      }
    }
  `);
  return {
    connected: true,
    readOnly: false,
    apiVersion: config.apiVersion,
    authMode: config.authMode,
    shopName: String(data?.shop?.name || ''),
    storeDomain: String(data?.shop?.myshopifyDomain || config.domain),
    currencyCode: String(data?.shop?.currencyCode || ''),
    checkedAt: new Date().toISOString(),
  };
}

async function fetchShopifyOrders(limit) {
  const { data } = await shopifyGraphQL(
    `query ErpRecentOrders($first: Int!) {
      orders(first: $first, sortKey: CREATED_AT, reverse: true) {
        nodes {
          id
          name
          createdAt
          cancelledAt
          displayFinancialStatus
          displayFulfillmentStatus
          totalPriceSet { shopMoney { amount currencyCode } }
          lineItems(first: 10) { nodes { quantity } }
        }
      }
    }`,
    { first: limit },
  );
  const nodes = Array.isArray(data?.orders?.nodes) ? data.orders.nodes : [];
  return {
    orders: nodes.map((order) => {
      const fulfillmentStatus = String(order?.displayFulfillmentStatus || '');
      const financialStatus = String(order?.displayFinancialStatus || '');
      const cancelled = Boolean(order?.cancelledAt);
      return {
        id: String(order?.id || ''),
        name: String(order?.name || ''),
        createdAt: String(order?.createdAt || '').slice(0, 10),
        cancelled,
        financialStatus,
        fulfillmentStatus,
        fulfillable: !cancelled && ['UNFULFILLED', 'PARTIALLY_FULFILLED', 'IN_PROGRESS', 'ON_HOLD'].includes(fulfillmentStatus.toUpperCase()),
        totalAmount: String(order?.totalPriceSet?.shopMoney?.amount || '0'),
        currencyCode: String(order?.totalPriceSet?.shopMoney?.currencyCode || ''),
        itemUnits: Array.isArray(order?.lineItems?.nodes)
          ? order.lineItems.nodes.reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0)
          : 0,
      };
    }),
  };
}

async function fetchShopifyProducts(limit) {
  const { data } = await shopifyGraphQL(
    `query ErpRecentProducts($first: Int!) {
      locations(first: 1) {
        nodes { id name }
      }
      products(first: $first, sortKey: UPDATED_AT, reverse: true) {
        nodes {
          id
          title
          status
          totalInventory
          variants(first: 5) {
            nodes {
              id
              sku
              price
              inventoryItem { id }
            }
          }
        }
      }
    }`,
    { first: limit },
  );
  const nodes = Array.isArray(data?.products?.nodes) ? data.products.nodes : [];
  const primaryLocation = data?.locations?.nodes?.[0] || null;
  const primaryLocationId = String(primaryLocation?.id || '');
  const primaryLocationName = String(primaryLocation?.name || '');
  return {
    primaryLocationId,
    primaryLocationName,
    products: nodes.map((product) => {
      const variants = Array.isArray(product?.variants?.nodes) ? product.variants.nodes : [];
      const firstVariant = variants[0] || {};
      return {
        id: String(product?.id || ''),
        title: String(product?.title || ''),
        status: String(product?.status || ''),
        totalInventory: Number(product?.totalInventory) || 0,
        primaryVariantId: String(firstVariant?.id || ''),
        inventoryItemId: String(firstVariant?.inventoryItem?.id || ''),
        primaryLocationId,
        primarySku: String(firstVariant?.sku || ''),
        primaryPrice: String(firstVariant?.price || ''),
        variantCount: variants.length,
      };
    }),
  };
}

function requireAdminConfirmation(body) {
  if (body?.confirmed !== true) {
    const err = new Error('Explicit confirmation is required before modifying live external store data.');
    err.status = 400;
    err.code = 'CONFIRMATION_REQUIRED';
    throw err;
  }
}

function extractUserErrors(payload) {
  const errs = Array.isArray(payload?.userErrors) ? payload.userErrors : [];
  if (errs.length > 0) {
    const err = new Error(errs.map((e) => String(e?.message || e?.code || 'Shopify rejected the change.')).join(' '));
    err.status = 400;
    err.code = 'SHOPIFY_USER_ERROR';
    throw err;
  }
}

async function updateShopifyProduct(body, actorEmail) {
  const productId = String(body?.productId || '').trim();
  if (!SHOPIFY_PRODUCT_GID_RE.test(productId)) {
    const err = new Error('Invalid Shopify Product ID.');
    err.status = 400;
    throw err;
  }
  const productInput = { id: productId };
  let hasProductChange = false;
  if (body?.title !== undefined) {
    const title = String(body.title).trim();
    if (!title || title.length > 255) {
      const err = new Error('Product title must be between 1 and 255 characters.');
      err.status = 400;
      throw err;
    }
    productInput.title = title;
    hasProductChange = true;
  }
  if (body?.status !== undefined && String(body.status).trim() !== '') {
    const status = String(body.status).trim().toUpperCase();
    if (!ALLOWED_PRODUCT_STATUSES.has(status)) {
      const err = new Error('Product status must be ACTIVE, DRAFT, or ARCHIVED.');
      err.status = 400;
      throw err;
    }
    productInput.status = status;
    hasProductChange = true;
  }

  let updatedProduct = null;
  if (hasProductChange) {
    const { data } = await shopifyGraphQL(
      `mutation ErpUpdateProduct($product: ProductUpdateInput!) {
        productUpdate(product: $product) {
          product { id title status updatedAt }
          userErrors { field message }
        }
      }`,
      { product: productInput },
    );
    extractUserErrors(data?.productUpdate);
    updatedProduct = data?.productUpdate?.product || null;
  }

  let updatedVariant = null;
  if (body?.variantId !== undefined && body?.price !== undefined && String(body.price).trim() !== '') {
    const variantId = String(body.variantId).trim();
    const numericPrice = Number(body.price);
    if (!SHOPIFY_VARIANT_GID_RE.test(variantId)) {
      const err = new Error('Invalid Shopify Variant ID.');
      err.status = 400;
      throw err;
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0 || numericPrice > 10_000_000) {
      const err = new Error('Price must be a valid non-negative number.');
      err.status = 400;
      throw err;
    }
    const { data } = await shopifyGraphQL(
      `mutation ErpUpdateVariantPrice($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
        productVariantsBulkUpdate(productId: $productId, variants: $variants) {
          productVariants { id price }
          userErrors { field message }
        }
      }`,
      {
        productId,
        variants: [{ id: variantId, price: numericPrice.toFixed(2) }],
      },
    );
    extractUserErrors(data?.productVariantsBulkUpdate);
    updatedVariant = data?.productVariantsBulkUpdate?.productVariants?.[0] || null;
  }

  if (!hasProductChange && !updatedVariant) {
    const err = new Error('Provide at least one field to update (title, status, or price).');
    err.status = 400;
    throw err;
  }

  console.info('Shopify product updated by admin:', { actorEmail, productId, updatedPrice: Boolean(updatedVariant) });
  return { updated: true, product: updatedProduct, variant: updatedVariant };
}

async function setShopifyInventory(body, actorEmail) {
  const inventoryItemId = String(body?.inventoryItemId || '').trim();
  const locationId = String(body?.locationId || '').trim();
  const quantity = Number(body?.quantity);
  if (!SHOPIFY_INVENTORY_ITEM_GID_RE.test(inventoryItemId)) {
    const err = new Error('Invalid Shopify Inventory Item ID.');
    err.status = 400;
    throw err;
  }
  if (!SHOPIFY_LOCATION_GID_RE.test(locationId)) {
    const err = new Error('Invalid Shopify Location ID.');
    err.status = 400;
    throw err;
  }
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
    const err = new Error('Stock quantity must be a whole number between 0 and 1,000,000.');
    err.status = 400;
    throw err;
  }

  const config = getShopifyConfig();
  const usesModernIdempotent = config.apiVersion >= '2026-04';
  const idempotencyKey = String(body?.idempotencyKey || randomUUID()).trim().slice(0, 128);
  const hasChangeFrom = body?.changeFromQuantity !== undefined && body?.changeFromQuantity !== null && body?.changeFromQuantity !== '';
  const changeFromQuantity = hasChangeFrom && Number.isInteger(Number(body.changeFromQuantity))
    ? Number(body.changeFromQuantity)
    : null;

  const query = usesModernIdempotent
    ? `mutation ErpSetInventory($input: InventorySetQuantitiesInput!, $idempotencyKey: String!) {
        inventorySetQuantities(input: $input) @idempotent(key: $idempotencyKey) {
          inventoryAdjustmentGroup {
            reason
            changes { name delta quantityAfterChange }
          }
          userErrors { code field message }
        }
      }`
    : `mutation ErpSetInventoryLegacy($input: InventorySetQuantitiesInput!) {
        inventorySetQuantities(input: $input) {
          inventoryAdjustmentGroup {
            reason
            changes { name delta quantityAfterChange }
          }
          userErrors { code field message }
        }
      }`;

  const quantityItem = usesModernIdempotent
    ? { inventoryItemId, locationId, quantity, changeFromQuantity }
    : { inventoryItemId, locationId, quantity };

  const input = usesModernIdempotent
    ? { name: 'available', reason: 'correction', quantities: [quantityItem] }
    : { name: 'available', reason: 'correction', ignoreCompareQuantity: true, quantities: [quantityItem] };

  const variables = usesModernIdempotent ? { input, idempotencyKey } : { input };
  const { data } = await shopifyGraphQL(query, variables);
  extractUserErrors(data?.inventorySetQuantities);
  const change = data?.inventorySetQuantities?.inventoryAdjustmentGroup?.changes?.[0] || null;
  console.info('Shopify inventory updated by admin:', { actorEmail, inventoryItemId, locationId, quantity });
  return { updated: true, quantity, change };
}

async function fulfillShopifyOrder(body, actorEmail) {
  const orderId = String(body?.orderId || '').trim();
  if (!SHOPIFY_ORDER_GID_RE.test(orderId)) {
    const err = new Error('Invalid Shopify Order ID.');
    err.status = 400;
    throw err;
  }
  const trackingNumber = String(body?.trackingNumber || '').trim().slice(0, 100);
  const trackingCompany = String(body?.trackingCompany || '').trim().slice(0, 100);
  const notifyCustomer = body?.notifyCustomer === true;

  const { data: orderData } = await shopifyGraphQL(
    `query ErpOrderFulfillmentOrders($orderId: ID!) {
      order(id: $orderId) {
        id
        name
        fulfillmentOrders(first: 10) {
          nodes {
            id
            status
            supportedActions { action }
          }
        }
      }
    }`,
    { orderId },
  );
  const fulfillmentOrders = Array.isArray(orderData?.order?.fulfillmentOrders?.nodes)
    ? orderData.order.fulfillmentOrders.nodes
    : [];
  const openOrders = fulfillmentOrders.filter((fo) => {
    const status = String(fo?.status || '').toUpperCase();
    const canFulfill = Array.isArray(fo?.supportedActions)
      && fo.supportedActions.some((a) => String(a?.action || '').toUpperCase() === 'CREATE_FULFILLMENT');
    return (status === 'OPEN' || status === 'IN_PROGRESS') && (canFulfill || !fo?.supportedActions?.length);
  });
  if (!openOrders.length) {
    const err = new Error('No open fulfillable items found for this Shopify order.');
    err.status = 400;
    err.code = 'NOT_FULFILLABLE';
    throw err;
  }

  const fulfillmentInput = {
    lineItemsByFulfillmentOrder: openOrders.map((fo) => ({ fulfillmentOrderId: fo.id })),
    notifyCustomer,
  };
  if (trackingNumber) {
    fulfillmentInput.trackingInfo = {
      number: trackingNumber,
      ...(trackingCompany ? { company: trackingCompany } : {}),
    };
  }

  const { data: fulfillData } = await shopifyGraphQL(
    `mutation ErpFulfillOrder($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id status }
        userErrors { field message }
      }
    }`,
    { fulfillment: fulfillmentInput },
  );
  extractUserErrors(fulfillData?.fulfillmentCreate);
  console.info('Shopify order fulfilled by admin:', { actorEmail, orderId, hasTracking: Boolean(trackingNumber) });
  return {
    fulfilled: true,
    orderName: String(orderData?.order?.name || ''),
    fulfillment: fulfillData?.fulfillmentCreate?.fulfillment || null,
  };
}

function hasAllEnv(names) {
  return names.every((name) => Boolean(String(process.env[name] || '').trim()));
}

function maskDomain(domain) {
  const clean = String(domain || '').toLowerCase();
  const suffix = '.myshopify.com';
  if (!clean.endsWith(suffix)) return '';
  const handle = clean.slice(0, -suffix.length);
  if (handle.length <= 3) return `***${suffix}`;
  return `${handle.slice(0, 2)}***${handle.slice(-1)}${suffix}`;
}

function clampLimit(value, fallback, max) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(max, Math.floor(num));
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutErr = new Error('Marketplace or ERP API request timed out. Please retry.');
      timeoutErr.status = 504;
      timeoutErr.code = 'INTEGRATION_TIMEOUT';
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function getB2bConfig({ allowMissing = false } = {}) {
  const apiKey = String(process.env.ERP_API_KEY || '').trim();
  const rawBase = String(process.env.B2B_API_BASE_URL || DEFAULT_B2B_API_BASE_URL).trim().replace(/\/+$/, '');
  let baseUrl = '';
  let hostValid = false;
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol === 'https:' && B2B_HOST_RE.test(parsed.hostname)) {
      baseUrl = parsed.toString().replace(/\/+$/, '');
      hostValid = true;
    }
  } catch {
    hostValid = false;
  }

  const keyValid = apiKey.length >= 24;
  const configured = hostValid && keyValid;

  if (!configured && !allowMissing) {
    const message = !hostValid
      ? 'B2B_API_BASE_URL must be a valid HTTPS URL on mahalaxmimanufacturer.com.'
      : 'ERP_API_KEY (minimum 24 characters) is not configured on the server. Add it in Vercel Env Vars (Secret) or frontend/.env.local.';
    const err = new Error(message);
    err.status = 503;
    err.code = 'PENDING_CONFIGURATION';
    throw err;
  }

  return { configured, apiKey, baseUrl };
}

async function callB2bApi(resource, { method = 'GET', params = {}, body = null } = {}) {
  const config = getB2bConfig();
  const url = new URL(config.baseUrl);
  url.searchParams.set('resource', resource);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      url.searchParams.set(key, String(value).trim());
    }
  });

  const response = await fetchWithTimeout(url.toString(), {
    method,
    headers: {
      Accept: 'application/json',
      'X-ERP-API-Key': config.apiKey,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  });

  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    const err = new Error(`Mahalaxmi B2B API returned an unreadable response (HTTP ${response.status}).`);
    err.status = 502;
    err.code = 'B2B_API_ERROR';
    throw err;
  }

  if (!response.ok || payload?.success === false) {
    const msg = String(payload?.error || payload?.message || `Mahalaxmi B2B API returned HTTP ${response.status}.`);
    const err = new Error(msg);
    err.status = response.status >= 400 && response.status < 600 ? response.status : 502;
    err.code = response.status === 503 ? 'B2B_DISABLED_OR_UNAVAILABLE'
      : response.status === 401 ? 'B2B_AUTH_FAILED'
        : 'B2B_API_ERROR';
    throw err;
  }
  return payload;
}

async function testB2bConnection() {
  const payload = await callB2bApi('summary');
  return {
    connected: true,
    siteUrl: 'https://mahalaxmimanufacturer.com',
    checkedAt: new Date().toISOString(),
    summary: payload?.summary || payload?.data || payload,
  };
}

async function fetchB2bOrders(reqBody) {
  const limit = clampLimit(reqBody?.limit, 50, 250);
  const status = String(reqBody?.status || '').trim().toUpperCase();
  const source = String(reqBody?.source || '').trim().toUpperCase();
  const payload = await callB2bApi('orders', {
    params: {
      limit,
      offset: clampOffset(reqBody?.offset),
      ...(status && B2B_ORDER_STATUSES.has(status) ? { status } : {}),
      ...(source === 'WEB' || source === 'FLUTTER_APP' ? { source } : {}),
      ...(reqBody?.orderNumber ? { orderNumber: String(reqBody.orderNumber).trim().slice(0, 60) } : {}),
    },
  });
  const rows = Array.isArray(payload?.orders) ? payload.orders : [];
  return {
    orders: rows.map((order) => ({
      id: String(order?.id ?? ''),
      orderNumber: String(order?.order_number || ''),
      createdAt: String(order?.created_at || '').slice(0, 10),
      source: String(order?.source || ''),
      companyName: String(order?.company_name || order?.customer_name || ''),
      isB2b: Boolean(order?.is_b2b),
      gstNumber: String(order?.gst_number || ''),
      subtotal: Number(order?.subtotal) || 0,
      totalTax: Number(order?.total_tax) || 0,
      totalAmount: Number(order?.total_amount) || 0,
      paymentMethod: String(order?.payment_method || ''),
      paymentStatus: String(order?.payment_status || ''),
      status: String(order?.status || ''),
      courierName: String(order?.courier_name || ''),
      trackingNumber: String(order?.tracking_number || ''),
      items: Array.isArray(order?.items) ? order.items.map((item) => ({
        productName: String(item?.product_name || ''),
        sku: String(item?.sku || ''),
        quantity: Number(item?.quantity) || 0,
        unitPrice: Number(item?.unit_price) || 0,
        totalPrice: Number(item?.total_price) || 0,
        gstRate: Number(item?.gst_rate) || 0,
      })) : [],
    })),
  };
}

async function updateB2bOrderStatus(reqBody, actorEmail) {
  const orderNumber = String(reqBody?.orderNumber || reqBody?.order_number || '').trim();
  const id = reqBody?.id !== undefined && String(reqBody.id).trim() !== '' ? String(reqBody.id).trim() : '';
  if (!orderNumber && !id) {
    const err = new Error('Order number or ID is required.');
    err.status = 400;
    throw err;
  }

  const updateBody = {
    ...(orderNumber ? { orderNumber } : { id }),
  };
  let hasField = false;

  if (reqBody?.status !== undefined && String(reqBody.status).trim() !== '') {
    const status = String(reqBody.status).trim().toUpperCase();
    if (!B2B_ORDER_STATUSES.has(status)) {
      const err = new Error('Invalid B2B order status.');
      err.status = 400;
      throw err;
    }
    updateBody.status = status;
    hasField = true;
  }

  const rawPaymentStatus = reqBody?.paymentStatus ?? reqBody?.payment_status;
  if (rawPaymentStatus !== undefined && String(rawPaymentStatus).trim() !== '') {
    const paymentStatus = String(rawPaymentStatus).trim().toUpperCase();
    if (!B2B_PAYMENT_STATUSES.has(paymentStatus)) {
      const err = new Error('Invalid B2B payment status.');
      err.status = 400;
      throw err;
    }
    updateBody.payment_status = paymentStatus;
    hasField = true;
  }

  const courierName = String(reqBody?.courierName ?? reqBody?.courier_name ?? '').trim().slice(0, 100);
  if (courierName) {
    updateBody.courier_name = courierName;
    hasField = true;
  }

  const trackingNumber = String(reqBody?.trackingNumber ?? reqBody?.tracking_number ?? '').trim().slice(0, 100);
  if (trackingNumber) {
    updateBody.tracking_number = trackingNumber;
    hasField = true;
  }

  const note = String(reqBody?.note || '').trim().slice(0, 240);
  if (note) {
    updateBody.note = note;
    hasField = true;
  }

  if (!hasField) {
    const err = new Error('Provide at least one field to update (status, payment status, courier, tracking, or note).');
    err.status = 400;
    throw err;
  }

  const result = await callB2bApi('order-status', { method: 'POST', body: updateBody });
  console.info('Mahalaxmi B2B order updated by admin:', { actorEmail, orderNumber: orderNumber || id, status: updateBody.status || '' });
  return result;
}

async function fetchB2bProducts(reqBody) {
  const limit = clampLimit(reqBody?.limit, 100, 500);
  const payload = await callB2bApi('products', {
    params: {
      limit,
      offset: clampOffset(reqBody?.offset),
      ...(reqBody?.sku ? { sku: String(reqBody.sku).trim().slice(0, 80) } : {}),
      ...(reqBody?.lowStock === true || reqBody?.lowStock === 'true' ? { lowStock: 'true' } : {}),
    },
  });
  const rows = Array.isArray(payload?.products) ? payload.products : [];
  return {
    products: rows.map((p) => ({
      id: String(p?.id ?? ''),
      name: String(p?.name || ''),
      sku: String(p?.sku || ''),
      categoryName: String(p?.category_name || ''),
      subcategory: String(p?.subcategory || ''),
      mrp: Number(p?.mrp) || 0,
      retailPrice: Number(p?.retail_price) || 0,
      stock: Number(p?.stock) || 0,
      moq: Number(p?.moq) || 0,
      hsnCode: String(p?.hsn_code || ''),
      gstRate: Number(p?.gst_rate) || 0,
      updatedAt: String(p?.updated_at || '').slice(0, 10),
    })),
  };
}

async function updateB2bStock(reqBody, actorEmail) {
  const rawItems = Array.isArray(reqBody?.items) ? reqBody.items : [];
  if (!rawItems.length || rawItems.length > 200) {
    const err = new Error('Provide between 1 and 200 items to update.');
    err.status = 400;
    throw err;
  }

  const items = rawItems.map((raw) => {
    const sku = String(raw?.sku || '').trim().slice(0, 100);
    const id = raw?.id !== undefined && String(raw.id).trim() !== '' ? String(raw.id).trim() : '';
    if (!sku && !id) {
      const err = new Error('Each item must include a SKU or ID.');
      err.status = 400;
      throw err;
    }
    const item = sku ? { sku } : { id };
    if (raw?.stock !== undefined && raw?.stock !== '') {
      const stock = Number(raw.stock);
      if (!Number.isInteger(stock) || stock < 0 || stock > 10_000_000) {
        const err = new Error(`Invalid stock quantity for ${sku || id}.`);
        err.status = 400;
        throw err;
      }
      item.stock = stock;
    }
    const retailPriceRaw = raw?.retail_price ?? raw?.retailPrice;
    if (retailPriceRaw !== undefined && retailPriceRaw !== '') {
      const retailPrice = Number(retailPriceRaw);
      if (!Number.isFinite(retailPrice) || retailPrice < 0 || retailPrice > 10_000_000) {
        const err = new Error(`Invalid retail price for ${sku || id}.`);
        err.status = 400;
        throw err;
      }
      item.retail_price = retailPrice;
    }
    if (raw?.mrp !== undefined && raw?.mrp !== '') {
      const mrp = Number(raw.mrp);
      if (!Number.isFinite(mrp) || mrp < 0 || mrp > 10_000_000) {
        const err = new Error(`Invalid MRP for ${sku || id}.`);
        err.status = 400;
        throw err;
      }
      item.mrp = mrp;
    }
    if (raw?.moq !== undefined && raw?.moq !== '') {
      const moq = Number(raw.moq);
      if (!Number.isInteger(moq) || moq < 1 || moq > 1_000_000) {
        const err = new Error(`Invalid MOQ for ${sku || id}.`);
        err.status = 400;
        throw err;
      }
      item.moq = moq;
    }
    const gstRaw = raw?.gst_rate ?? raw?.gstRate;
    if (gstRaw !== undefined && gstRaw !== '') {
      const gst = Number(gstRaw);
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
        const err = new Error(`Invalid GST rate for ${sku || id}.`);
        err.status = 400;
        throw err;
      }
      item.gst_rate = gst;
    }
    const hsn = String(raw?.hsn_code ?? raw?.hsnCode ?? '').trim().slice(0, 32);
    if (hsn) item.hsn_code = hsn;
    return item;
  });

  const result = await callB2bApi('stock', { method: 'POST', body: { items } });
  console.info('Mahalaxmi B2B stock updated by admin:', { actorEmail, count: items.length });
  return result;
}

async function fetchB2bRfqs(reqBody) {
  const limit = clampLimit(reqBody?.limit, 50, 200);
  const payload = await callB2bApi('rfqs', {
    params: {
      limit,
      offset: clampOffset(reqBody?.offset),
    },
  });
  const rows = Array.isArray(payload?.rfqs) ? payload.rfqs : [];
  return {
    rfqs: rows.map((rfq) => ({
      id: String(rfq?.id ?? ''),
      companyName: String(rfq?.company_name || rfq?.name || ''),
      productName: String(rfq?.product_name || rfq?.subject || rfq?.product || ''),
      quantity: Number(rfq?.quantity) || 0,
      status: String(rfq?.status || 'OPEN'),
      createdAt: String(rfq?.created_at || '').slice(0, 10),
    })),
  };
}

function clampOffset(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}
