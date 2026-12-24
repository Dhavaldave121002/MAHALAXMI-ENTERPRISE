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
  const globalRule = vercel.headers?.find((rule) => rule.source === '/(.*)');
  const globalHeaders = globalRule?.headers || [];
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

test('Mahalaxmi B2B API connector uses X-ERP-API-Key, strips PII, validates writes, and blocks SSRF', async () => {
  const { default: handler } = await loadFreshHandler();
  const originalFetch = globalThis.fetch;
  const seenCalls = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.startsWith('https://script.google.com/')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, data: { role: 'ADMIN', user: 'owner@example.com' } }),
      };
    }
    seenCalls.push({ url: target, method: init.method, headers: init.headers, body: init.body });
    if (target.includes('resource=summary')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, summary: { orders: 12, products: 80 } }) };
    }
    if (target.includes('resource=orders')) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          success: true,
          orders: [{
            id: 101,
            order_number: 'MLX-B2B-9001',
            source: 'WEB',
            customer_name: 'Buyer One',
            customer_email: 'private@buyer.test',
            customer_phone: '9999988888',
            shipping_address: 'Secret street 1',
            company_name: 'Buyer Textiles Pvt Ltd',
            is_b2b: true,
            gst_number: '24AAAAA0000A1Z5',
            subtotal: 10000,
            total_tax: 500,
            total_amount: 10500,
            payment_method: 'RAZORPAY',
            payment_status: 'PAID',
            status: 'PLACED',
            created_at: '2026-12-20T12:00:00Z',
            items: [{ product_name: 'Cotton Roll', sku: 'CR-01', quantity: 10, unit_price: 1000, total_price: 10000, gst_rate: 5 }],
          }],
        }),
      };
    }
    if (target.includes('resource=order-status')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, orderNumber: 'MLX-B2B-9001', message: 'Updated' }) };
    }
    if (target.includes('resource=stock')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, updatedCount: 1, totalRequested: 1 }) };
    }
    throw new Error(`Unexpected URL: ${target}`);
  };

  try {
    await withEnv({
      ...BASE_ERP_ENV,
      ERP_API_KEY: 'b2b_secret_key_for_unit_tests_1234567890',
      B2B_API_BASE_URL: undefined,
    }, async () => {
      // Status never leaks ERP_API_KEY
      const stRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm-b2b' }, body: { action: 'getStatus' } }, stRes);
      assert.equal(stRes.statusCode, 200);
      assert.equal(JSON.stringify(stRes.body).includes('b2b_secret_key_for_unit_tests_1234567890'), false);
      const b2b = stRes.body.data.channels.find((c) => c.id === 'mahalaxmi_b2b');
      assert.equal(b2b.configured, true);

      // Summary check sends X-ERP-API-Key
      const testRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm-b2b' }, body: { action: 'testB2b' } }, testRes);
      assert.equal(testRes.statusCode, 200);
      assert.equal(testRes.body.data.connected, true);
      assert.equal(seenCalls[0].headers['X-ERP-API-Key'], 'b2b_secret_key_for_unit_tests_1234567890');

      // Orders list strips private email/phone/address
      const ordRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm-b2b' }, body: { action: 'listB2bOrders', limit: 20 } }, ordRes);
      assert.equal(ordRes.statusCode, 200);
      const ordRaw = JSON.stringify(ordRes.body);
      assert.equal(ordRaw.includes('private@buyer.test'), false);
      assert.equal(ordRaw.includes('9999988888'), false);
      assert.equal(ordRaw.includes('Secret street 1'), false);
      assert.equal(ordRes.body.data.orders[0].orderNumber, 'MLX-B2B-9001');

      // Write actions require confirmed: true
      const unconf = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-b2b' },
        body: { action: 'updateB2bOrderStatus', orderNumber: 'MLX-B2B-9001', status: 'PACKED' },
      }, unconf);
      assert.equal(unconf.statusCode, 400);
      assert.equal(unconf.body.code, 'CONFIRMATION_REQUIRED');

      // Valid order status POST
      const updOrd = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-b2b' },
        body: { action: 'updateB2bOrderStatus', confirmed: true, orderNumber: 'MLX-B2B-9001', status: 'DISPATCHED', courierName: 'Delhivery', trackingNumber: 'DL123' },
      }, updOrd);
      assert.equal(updOrd.statusCode, 200);
      const ordWriteCall = seenCalls.find((c) => c.url.includes('resource=order-status'));
      assert.equal(ordWriteCall.method, 'POST');
      assert.equal(JSON.parse(ordWriteCall.body).status, 'DISPATCHED');

      // Valid stock POST
      const updStk = createMockRes();
      await handler({
        method: 'POST',
        headers: { authorization: 'Bearer adm-b2b' },
        body: { action: 'updateB2bStock', confirmed: true, items: [{ sku: 'CR-01', stock: 150, retail_price: 950 }] },
      }, updStk);
      assert.equal(updStk.statusCode, 200);
      const stkWriteCall = seenCalls.find((c) => c.url.includes('resource=stock'));
      assert.equal(stkWriteCall.method, 'POST');
    });

    // SSRF guard blocks non-mahalaxmimanufacturer.com URL
    await withEnv({
      ...BASE_ERP_ENV,
      ERP_API_KEY: 'b2b_secret_key_for_unit_tests_1234567890',
      B2B_API_BASE_URL: 'https://evil.example.com/api/erp',
    }, async () => {
      const ssrfRes = createMockRes();
      await handler({ method: 'POST', headers: { authorization: 'Bearer adm-b2b' }, body: { action: 'testB2b' } }, ssrfRes);
      assert.equal(ssrfRes.statusCode, 503);
      assert.equal(ssrfRes.body.code, 'PENDING_CONFIGURATION');
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const moduleScreen = readRepo('frontend/src/ModuleScreen.tsx');
  const vite = readRepo('frontend/vite.config.ts');
  assert.match(moduleScreen, /const showB2bPlatformPanel = bootstrap\.role === 'ADMIN' && moduleName === 'B2B_Orders'/);
  assert.match(moduleScreen, /<B2bLivePanel/);
  assert.match(vite, /'ERP_API_KEY'/);
});
