import { createHash, randomUUID } from 'node:crypto';

const REQUEST_TIMEOUT_MS = 15_000;
const ADMIN_CACHE_TTL_MS = 15_000;
const MAX_ADMIN_CACHE_ENTRIES = 64;
const SHOPIFY_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const SHOPIFY_API_VERSION_RE = /^\d{4}-\d{2}$/;
const SHOPIFY_PRODUCT_GID_RE = /^gid:\/\/shopify\/Product\/\d+$/;
const SHOPIFY_VARIANT_GID_RE = /^gid:\/\/shopify\/ProductVariant\/\d+$/;
const SHOPIFY_INVENTORY_ITEM_GID_RE = /^gid:\/\/shopify\/InventoryItem\/\d+$/;
const SHOPIFY_LOCATION_GID_RE = /^gid:\/\/shopify\/Location\/\d+$/;
const SHOPIFY_ORDER_GID_RE = /^gid:\/\/shopify\/Order\/\d+$/;
const ALLOWED_PRODUCT_STATUSES = new Set(['ACTIVE', 'DRAFT', 'ARCHIVED']);
const DEFAULT_SHOPIFY_API_VERSION = '2026-10';

const ALLOWED_ACTIONS = new Set([
  'getStatus',
  'testShopify',
  'listShopifyOrders',
  'listShopifyProducts',
  'updateShopifyProduct',
  'setShopifyInventory',
  'fulfillShopifyOrder',
]);

// Short-lived in-memory cache for Dev Dashboard client_credentials tokens (per warm instance).
let cachedShopifyToken = {
  domain: '',
  token: '',
  expiresAt: 0,
};

// Short-lived cache keyed strictly by SHA-256 hash of bearer token (never stores raw tokens).
const adminSessionCache = new Map();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST for integration requests.' });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: 'Cross-origin integration requests are not allowed.' });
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
      return res.status(200).json({ data: await fetchShopifyOrders(limit) });
    }
    if (action === 'listShopifyProducts') {
      const limit = clampLimit(req.body?.limit, 25, 50);
      return res.status(200).json({ data: await fetchShopifyProducts(limit) });
    }
    if (action === 'updateShopifyProduct') {
      requireAdminConfirmation(req.body);
      return res.status(200).json({ data: await updateShopifyProduct(req.body, adminCheck.user) });
    }
    if (action === 'setShopifyInventory') {
      requireAdminConfirmation(req.body);
      return res.status(200).json({ data: await setShopifyInventory(req.body, adminCheck.user) });
    }
    if (action === 'fulfillShopifyOrder') {
      requireAdminConfirmation(req.body);
      return res.status(200).json({ data: await fulfillShopifyOrder(req.body, adminCheck.user) });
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
  return {
    secretStorageMode: 'SERVER_ENV_ONLY',
    updatedAt: new Date().toISOString(),
    channels: [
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
  const origin = req.headers?.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === String(req.headers?.host || '');
  } catch {
    return false;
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
    const err = new Error('Explicit confirmation is required before modifying live Shopify store data.');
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
