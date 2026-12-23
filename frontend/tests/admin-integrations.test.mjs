import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

function createMockRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    status(code) {
      statusCode = code;
      return {
        json(payload) {
          body = payload;
          return payload;
        },
      };
    },
  };
}

function withEnv(envUpdates, fn) {
  const keys = Object.keys(envUpdates);
  const previous = {};
  for (const key of keys) {
    previous[key] = process.env[key];
    if (envUpdates[key] === undefined) delete process.env[key];
    else process.env[key] = envUpdates[key];
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    });
}

const BASE_ERP_ENV = {
  GAS_API_URL: 'https://script.google.com/macros/s/test-deploy/exec',
  ERP_PROXY_TOKEN: 'x'.repeat(40),
};

async function loadFreshHandler() {
  const url = new URL(`../api/integrations.js?t=${Date.now()}-${Math.random()}`, import.meta.url);
  return import(url.href);
}

test('integrations API rejects non-POST, missing auth, and unsupported actions with strict headers', async () => {
  const { default: handler } = await loadFreshHandler();
  await withEnv(BASE_ERP_ENV, async () => {
    const getRes = createMockRes();
    await handler({ method: 'GET', headers: {}, body: {} }, getRes);
    assert.equal(getRes.statusCode, 405);
    assert.equal(getRes.headers['cache-control'], 'no-store');
    assert.equal(getRes.headers['referrer-policy'], 'no-referrer');
    assert.equal(getRes.headers['x-content-type-options'], 'nosniff');

    const unauthRes = createMockRes();
    await handler({ method: 'POST', headers: {}, body: { action: 'getStatus' } }, unauthRes);
    assert.equal(unauthRes.statusCode, 401);

    const badActionRes = createMockRes();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer valid-token' },
      body: { action: 'deleteAllOrders' },
    }, badActionRes);
    assert.equal(badActionRes.statusCode, 400);
  });
});

test('integrations API strictly rejects non-ADMIN ERP roles before touching Shopify', async () => {
  const { default: handler } = await loadFreshHandler();
  const originalFetch = globalThis.fetch;
  const calledUrls = [];
  globalThis.fetch = async (url) => {
    calledUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, data: { role: 'SUPERVISOR', user: 'sup@example.com' } }),
    };
  };
  try {
    await withEnv({
      ...BASE_ERP_ENV,
      SHOPIFY_STORE_DOMAIN: 'mahalaxmi-test.myshopify.com',
      SHOPIFY_ADMIN_ACCESS_TOKEN: 'shpat_secret_never_leak',
    }, async () => {
      const res = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer sup-token' },
        body: { action: 'testShopify' },
      }, res);
      assert.equal(res.statusCode, 403);
      assert.equal(res.body.code, 'FORBIDDEN');
      assert.equal(calledUrls.length, 1);
      assert.match(calledUrls[0], /^https:\/\/script\.google\.com\//);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('getStatus masks store domain and never discloses secret values', async () => {
  const { default: handler } = await loadFreshHandler();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ ok: true, data: { role: 'ADMIN', user: 'owner@example.com' } }),
  });
  try {
    await withEnv({
      ...BASE_ERP_ENV,
      SHOPIFY_STORE_DOMAIN: 'mahalaxmi-store.myshopify.com',
      SHOPIFY_CLIENT_ID: 'client-id-secret-val',
      SHOPIFY_CLIENT_SECRET: 'client-secret-never-leak',
      SHOPIFY_ADMIN_ACCESS_TOKEN: undefined,
      SHOPIFY_API_VERSION: '2026-01',
    }, async () => {
      const res = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer admin-token' },
        body: { action: 'getStatus' },
      }, res);
      assert.equal(res.statusCode, 200);
      const raw = JSON.stringify(res.body);
      assert.equal(raw.includes('client-id-secret-val'), false);
      assert.equal(raw.includes('client-secret-never-leak'), false);
      assert.equal(raw.includes('mahalaxmi-store.myshopify.com'), false);
      const shopify = res.body.data.channels.find((c) => c.id === 'shopify');
      assert.equal(shopify.configured, true);
      assert.equal(shopify.authMode, 'client_credentials');
      assert.match(shopify.storeDomain, /^ma\*\*\*e\.myshopify\.com$/);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testShopify exchanges client_credentials token, caches it, and handles invalid domain safely', async () => {
  const { default: handler } = await loadFreshHandler();
  const originalFetch = globalThis.fetch;
  let oauthCalls = 0;
  let graphqlCalls = 0;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.startsWith('https://script.google.com/')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, data: { role: 'ADMIN', user: 'owner@example.com' } }),
      };
    }
    if (target.endsWith('/admin/oauth/access_token')) {
      oauthCalls += 1;
      assert.match(String(init.body), /grant_type=client_credentials/);
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'shp_ac_temp_123', expires_in: 86400 }),
      };
    }
    if (target.endsWith('/graphql.json')) {
      graphqlCalls += 1;
      assert.equal(init.headers['X-Shopify-Access-Token'], 'shp_ac_temp_123');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            shop: {
              name: 'Mahalaxmi Enterprise',
              myshopifyDomain: 'mahalaxmi-store.myshopify.com',
              currencyCode: 'INR',
            },
            orders: {
              nodes: [{
                id: 'gid://shopify/Order/1',
                name: '#1001',
                createdAt: '2026-12-20T10:00:00Z',
                displayFinancialStatus: 'PAID',
                displayFulfillmentStatus: 'UNFULFILLED',
                totalPriceSet: { shopMoney: { amount: '1499.00', currencyCode: 'INR' } },
                lineItems: { nodes: [{ quantity: 2 }, { quantity: 1 }] },
              }],
            },
            products: {
              nodes: [{
                id: 'gid://shopify/Product/1',
                title: 'Silk Saree',
                status: 'ACTIVE',
                totalInventory: 18,
                variants: { nodes: [{ sku: 'MLX-SR-01', price: '1499.00' }] },
              }],
            },
          },
        }),
      };
    }
    throw new Error(`Unexpected fetch URL: ${target}`);
  };
  try {
    await withEnv({
      ...BASE_ERP_ENV,
      SHOPIFY_STORE_DOMAIN: 'mahalaxmi-store.myshopify.com',
      SHOPIFY_CLIENT_ID: 'cid-123',
      SHOPIFY_CLIENT_SECRET: 'csec-456',
      SHOPIFY_ADMIN_ACCESS_TOKEN: undefined,
    }, async () => {
      const testRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm' }, body: { action: 'testShopify' } }, testRes);
      assert.equal(testRes.statusCode, 200);
      assert.equal(testRes.body.data.connected, true);
      assert.equal(testRes.body.data.readOnly, false);
      assert.equal(testRes.body.data.shopName, 'Mahalaxmi Enterprise');

      const ordersRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm' }, body: { action: 'listShopifyOrders', limit: 5 } }, ordersRes);
      assert.equal(ordersRes.statusCode, 200);
      assert.equal(ordersRes.body.data.orders[0].itemUnits, 3);
      assert.equal(ordersRes.body.data.orders[0].name, '#1001');

      const prodRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm' }, body: { action: 'listShopifyProducts', limit: 5 } }, prodRes);
      assert.equal(prodRes.statusCode, 200);
      assert.equal(prodRes.body.data.products[0].primarySku, 'MLX-SR-01');

      assert.equal(oauthCalls, 1, 'OAuth token should be cached across calls');
      assert.equal(graphqlCalls, 3);
    });

    await withEnv({
      ...BASE_ERP_ENV,
      SHOPIFY_STORE_DOMAIN: 'evil.example.com',
      SHOPIFY_ADMIN_ACCESS_TOKEN: 'shpat_x',
    }, async () => {
      const badDomainRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm' }, body: { action: 'testShopify' } }, badDomainRes);
      assert.equal(badDomainRes.statusCode, 503);
      assert.equal(badDomainRes.body.code, 'PENDING_CONFIGURATION');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('App, vercel.json, and vite.config.ts wire AdminIntegrationsPanel securely', () => {
  const app = readRepo('frontend/src/App.tsx');
  const vercel = JSON.parse(readRepo('frontend/vercel.json'));
  const vite = readRepo('frontend/vite.config.ts');
  assert.match(app, /bootstrap\.role === 'ADMIN' &&[\s\S]*?<AdminIntegrationsPanel/);
  assert.equal(vercel.functions['api/integrations.js'].maxDuration, 30);
  assert.match(vite, /\/api\/integrations/);
  const globalHeaders = vercel.headers?.[0]?.headers || [];
  const headerMap = Object.fromEntries(globalHeaders.map((h) => [h.key.toLowerCase(), h.value]));
  assert.equal(headerMap['x-content-type-options'], 'nosniff');
  assert.equal(headerMap['x-frame-options'], 'DENY');
  assert.equal(headerMap['referrer-policy'], 'no-referrer');
  assert.match(headerMap['strict-transport-security'], /max-age=31536000/);
  assert.match(headerMap['permissions-policy'], /camera=\(self\)/);
  assert.match(headerMap['content-security-policy'], /frame-ancestors 'none'/);
});

test('erp.js and integrations.js reject cross-origin requests and cache SHA-256 admin verification', async () => {
  const { default: erpHandler } = await import(`../api/erp.js?t=${Date.now()}`);
  const { default: intHandler } = await loadFreshHandler();
  await withEnv(BASE_ERP_ENV, async () => {
    const crossErp = createMockRes();
    await erpHandler({
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'erp.mahalaxmi.example', authorization: 'Bearer tok' },
      body: { action: 'getErpBootstrap', args: [] },
    }, crossErp);
    assert.equal(crossErp.statusCode, 403);
    assert.equal(crossErp.headers['x-frame-options'], 'DENY');

    const crossInt = createMockRes();
    await intHandler({
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'erp.mahalaxmi.example', authorization: 'Bearer tok' },
      body: { action: 'getStatus' },
    }, crossInt);
    assert.equal(crossInt.statusCode, 403);
  });

  const originalFetch = globalThis.fetch;
  let gasCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://script.google.com/')) {
      gasCalls += 1;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, data: { role: 'ADMIN', user: 'owner@example.com' } }),
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  try {
    await withEnv({ ...BASE_ERP_ENV, SHOPIFY_STORE_DOMAIN: undefined }, async () => {
      const r1 = createMockRes();
      await intHandler({ method: 'POST', headers: { authorization: 'Bearer admin-cache-test' }, body: { action: 'getStatus' } }, r1);
      const r2 = createMockRes();
      await intHandler({ method: 'POST', headers: { authorization: 'Bearer admin-cache-test' }, body: { action: 'getStatus' } }, r2);
      assert.equal(r1.statusCode, 200);
      assert.equal(r2.statusCode, 200);
      assert.equal(gasCalls, 1, 'SHA-256 admin session cache should avoid redundant Apps Script verification calls');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Shopify write actions require confirmation, validate GIDs, and use @idempotent for 2026-10 inventory updates', async () => {
  const { default: handler } = await loadFreshHandler();
  const originalFetch = globalThis.fetch;
  const seenQueries = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.startsWith('https://script.google.com/')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, data: { role: 'ADMIN', user: 'owner@example.com' } }),
      };
    }
    const payload = JSON.parse(String(init.body || '{}'));
    seenQueries.push({ query: String(payload.query || ''), variables: payload.variables || {} });
    if (payload.query.includes('productUpdate')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { productUpdate: { product: { id: 'gid://shopify/Product/1', title: 'New Saree', status: 'ACTIVE' }, userErrors: [] } } }),
      };
    }
    if (payload.query.includes('productVariantsBulkUpdate')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { productVariantsBulkUpdate: { productVariants: [{ id: 'gid://shopify/ProductVariant/10', price: '1599.00' }], userErrors: [] } } }),
      };
    }
    if (payload.query.includes('inventorySetQuantities')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            inventorySetQuantities: {
              inventoryAdjustmentGroup: { reason: 'correction', changes: [{ name: 'available', delta: 5, quantityAfterChange: 25 }] },
              userErrors: [],
            },
          },
        }),
      };
    }
    if (payload.query.includes('fulfillmentOrders')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            order: {
              id: 'gid://shopify/Order/5',
              name: '#1005',
              fulfillmentOrders: {
                nodes: [{ id: 'gid://shopify/FulfillmentOrder/55', status: 'OPEN', supportedActions: [{ action: 'CREATE_FULFILLMENT' }] }],
              },
            },
          },
        }),
      };
    }
    if (payload.query.includes('fulfillmentCreate')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: { fulfillmentCreate: { fulfillment: { id: 'gid://shopify/Fulfillment/9', status: 'SUCCESS' }, userErrors: [] } } }),
      };
    }
    throw new Error(`Unexpected GraphQL query: ${payload.query}`);
  };
  try {
    await withEnv({
      ...BASE_ERP_ENV,
      SHOPIFY_STORE_DOMAIN: 'wrapzy-2.myshopify.com',
      SHOPIFY_ADMIN_ACCESS_TOKEN: 'shpat_write_test',
      SHOPIFY_API_VERSION: '2026-10',
    }, async () => {
      // Missing confirmed: true must be rejected with 400
      const unconfirmed = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-write' },
        body: { action: 'updateShopifyProduct', productId: 'gid://shopify/Product/1', title: 'Nope' },
      }, unconfirmed);
      assert.equal(unconfirmed.statusCode, 400);
      assert.equal(unconfirmed.body.code, 'CONFIRMATION_REQUIRED');

      // Invalid GID must be rejected
      const badGid = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-write' },
        body: { action: 'setShopifyInventory', confirmed: true, inventoryItemId: 'bad', locationId: 'gid://shopify/Location/1', quantity: 5 },
      }, badGid);
      assert.equal(badGid.statusCode, 400);

      // Update product title + status + variant price
      const updProd = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-write' },
        body: {
          action: 'updateShopifyProduct',
          confirmed: true,
          productId: 'gid://shopify/Product/1',
          title: 'New Saree',
          status: 'ACTIVE',
          variantId: 'gid://shopify/ProductVariant/10',
          price: '1599',
        },
      }, updProd);
      assert.equal(updProd.statusCode, 200);
      assert.equal(updProd.body.data.updated, true);

      // Inventory update uses @idempotent directive on 2026-10
      const updInv = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-write' },
        body: {
          action: 'setShopifyInventory',
          confirmed: true,
          inventoryItemId: 'gid://shopify/InventoryItem/99',
          locationId: 'gid://shopify/Location/1',
          quantity: 25,
        },
      }, updInv);
      assert.equal(updInv.statusCode, 200);
      const invCall = seenQueries.find((q) => q.query.includes('inventorySetQuantities'));
      assert.match(invCall.query, /@idempotent\(key:\s*\$idempotencyKey\)/);
      assert.ok(invCall.variables.idempotencyKey);

      // Order fulfillment with tracking
      const ful = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-write' },
        body: {
          action: 'fulfillShopifyOrder',
          confirmed: true,
          orderId: 'gid://shopify/Order/5',
          trackingNumber: 'DEL123456',
          trackingCompany: 'Delhivery',
        },
      }, ful);
      assert.equal(ful.statusCode, 200);
      assert.equal(ful.body.data.fulfilled, true);
      assert.equal(ful.body.data.orderName, '#1005');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ModuleScreen mounts live Shopify Orders & Listings panel for ADMIN platform view with duplicate-safe sync', () => {
  const moduleScreen = readRepo('frontend/src/ModuleScreen.tsx');
  const panel = readRepo('frontend/src/AdminIntegrationsPanel.tsx');
  const integrations = readRepo('frontend/api/integrations.js');

  assert.match(moduleScreen, /const showShopifyPlatformPanel = bootstrap\.role === 'ADMIN'/);
  assert.match(moduleScreen, /moduleName === 'Marketplace_Orders' && debouncedSearch\.toLowerCase\(\)\.includes\('shopify'\)/);
  assert.match(moduleScreen, /moduleName === 'Product_Listings'/);
  assert.match(moduleScreen, /<ShopifyLivePanel/);

  assert.match(panel, /export function ShopifyLivePanel\(/);
  assert.match(panel, /Sync Orders → ERP/);
  assert.match(panel, /normalizeShopifyOrderNumber/);
  assert.match(panel, /mapShopifyOrderStatus/);
  assert.match(panel, /existingNumbers\.has/);

  assert.match(integrations, /clampLimit\(req\.body\?\.limit, 25, 50\)/);
  assert.match(integrations, /cancelledAt/);
});
