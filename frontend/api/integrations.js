import { createHash } from 'node:crypto';

const REQUEST_TIMEOUT_MS = 15_000;
const ADMIN_CACHE_TTL_MS = 15_000;
const MAX_ADMIN_CACHE_ENTRIES = 64;
const SHOPIFY_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;
const SHOPIFY_API_VERSION_RE = /^\d{4}-\d{2}$/;
const DEFAULT_SHOPIFY_API_VERSION = '2026-01';

const ALLOWED_ACTIONS = new Set([
  'getStatus',
  'testShopify',
  'listShopifyOrders',
  'listShopifyProducts',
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
      const limit = clampLimit(req.body?.limit, 10, 25);
      return res.status(200).json({ data: await fetchShopifyOrders(limit) });
    }
    if (action === 'listShopifyProducts') {
      const limit = clampLimit(req.body?.limit, 10, 25);
      return res.status(200).json({ data: await fetchShopifyProducts(limit) });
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
        readOnly: true,
        requiredEnvVars: shopify.configured
          ? []
          : ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (or SHOPIFY_ADMIN_ACCESS_TOKEN)'],
        note: shopify.configured
          ? 'Server-side credentials detected. Run Test Connection to verify live access.'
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
    readOnly: true,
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
    readOnly: true,
    orders: nodes.map((order) => ({
      id: String(order?.id || ''),
      name: String(order?.name || ''),
      createdAt: String(order?.createdAt || '').slice(0, 10),
      financialStatus: String(order?.displayFinancialStatus || ''),
      fulfillmentStatus: String(order?.displayFulfillmentStatus || ''),
      totalAmount: String(order?.totalPriceSet?.shopMoney?.amount || '0'),
      currencyCode: String(order?.totalPriceSet?.shopMoney?.currencyCode || ''),
      itemUnits: Array.isArray(order?.lineItems?.nodes)
        ? order.lineItems.nodes.reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0)
        : 0,
    })),
  };
}

async function fetchShopifyProducts(limit) {
  const { data } = await shopifyGraphQL(
    `query ErpRecentProducts($first: Int!) {
      products(first: $first, sortKey: UPDATED_AT, reverse: true) {
        nodes {
          id
          title
          status
          totalInventory
          variants(first: 5) { nodes { sku price } }
        }
      }
    }`,
    { first: limit },
  );
  const nodes = Array.isArray(data?.products?.nodes) ? data.products.nodes : [];
  return {
    readOnly: true,
    products: nodes.map((product) => {
      const variants = Array.isArray(product?.variants?.nodes) ? product.variants.nodes : [];
      return {
        id: String(product?.id || ''),
        title: String(product?.title || ''),
        status: String(product?.status || ''),
        totalInventory: Number(product?.totalInventory) || 0,
        primarySku: String(variants[0]?.sku || ''),
        primaryPrice: String(variants[0]?.price || ''),
        variantCount: variants.length,
      };
    }),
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
