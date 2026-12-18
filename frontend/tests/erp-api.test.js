import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import handler from '../api/erp.js';

const originalEnv = {
  GAS_API_URL: process.env.GAS_API_URL,
  ERP_PROXY_TOKEN: process.env.ERP_PROXY_TOKEN,
};
const originalFetch = globalThis.fetch;

afterEach(() => {
  Object.entries(originalEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
  globalThis.fetch = originalFetch;
});

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
}

function configureServer() {
  process.env.GAS_API_URL = 'https://script.google.com/macros/s/deployment/exec';
  process.env.ERP_PROXY_TOKEN = 'server-only-proxy-secret-with-more-than-32-characters';
}

test('rejects methods other than POST', async () => {
  const res = responseRecorder();
  await handler({ method: 'GET', headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, 'POST');
});

test('reports missing Apps Script configuration instead of returning demo data', async () => {
  delete process.env.GAS_API_URL;
  delete process.env.ERP_PROXY_TOKEN;
  const res = responseRecorder();
  await handler({ method: 'POST', headers: {}, body: { action: 'getErpBootstrap' } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'PENDING_CONFIGURATION');
});

test('forwards only the session token and approved ERP action to Apps Script', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), process.env.GAS_API_URL);
    requestBody = JSON.parse(init.body);
    return Response.json({ ok: true, data: { role: 'ADMIN' } });
  };

  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer short-lived-apps-script-token' },
    body: { action: 'getErpBootstrap', args: [] },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, { role: 'ADMIN' });
  assert.equal(requestBody.accessToken, 'short-lived-apps-script-token');
  assert.equal(requestBody.proxyToken, process.env.ERP_PROXY_TOKEN);
  assert.equal(requestBody.action, 'getErpBootstrap');
  assert.equal(Object.prototype.hasOwnProperty.call(requestBody, 'email'), false);
});

test('logs slow ERP actions with duration but never logs request credentials', async () => {
  configureServer();
  const originalNow = Date.now;
  const originalWarn = console.warn;
  const logEntries = [];
  let now = 0;
  Date.now = () => now;
  console.warn = (...args) => logEntries.push(args);
  globalThis.fetch = async () => {
    now = 12_000;
    return Response.json({ ok: true, data: { records: [], total: 0 } });
  };

  try {
    const res = responseRecorder();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer sensitive-session-token' },
      body: { action: 'listRecords', args: ['Product_Categories', { limit: 50 }] },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0][0], 'Slow ERP API request:');
    assert.deepEqual(logEntries[0][1], { action: 'listRecords', durationMs: 12_000, status: 200 });
    assert.equal(JSON.stringify(logEntries).includes('sensitive-session-token'), false);
  } finally {
    Date.now = originalNow;
    console.warn = originalWarn;
  }
});

test('forwards month and pagination for authorized accounting records', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return Response.json({ ok: true, data: { records: [], total: 0, offset: 0, limit: 50 } });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer supervisor-session-token' },
    body: {
      action: 'getMonthlyAccountingRecords',
      args: ['2026-11', 0, 50],
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'getMonthlyAccountingRecords');
  assert.deepEqual(requestBody.args, ['2026-11', 0, 50]);
});

test('forwards inventory item option requests through the ERP proxy', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return Response.json({ ok: true, data: [{ id: 'product-id', code: 'MLX-123', name: 'Sample shirt' }] });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer inventory-session-token' },
    body: { action: 'getInventoryItemOptions', args: ['PRODUCT'] },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'getInventoryItemOptions');
  assert.deepEqual(requestBody.args, ['PRODUCT']);
});

test('forwards image-enabled production product picker requests through the ERP proxy', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return Response.json({
      ok: true,
      data: [{ id: 'product-id', sku: 'MLX-123', name: 'Sample shirt', imageFileId: 'image' }],
    });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer production-session-token' },
    body: { action: 'getProductionProductOptions', args: [] },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'getProductionProductOptions');
  assert.deepEqual(requestBody.args, []);
});

test('forwards P&L and sales order item option actions through the ERP proxy', async () => {
  configureServer();
  const forwarded = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    forwarded.push(body);
    return Response.json({ ok: true, data: {} });
  };
  for (const [action, args] of [
    ['getMonthlyProfitAndLoss', ['2026-03']],
    ['getSalesOrderItemOptions', []],
  ]) {
    const res = responseRecorder();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer admin-session-token' },
      body: { action, args },
    }, res);
    assert.equal(res.statusCode, 200);
  }
  assert.deepEqual(forwarded.map(({ action, args }) => ({ action, args })), [
    { action: 'getMonthlyProfitAndLoss', args: ['2026-03'] },
    { action: 'getSalesOrderItemOptions', args: [] },
  ]);
});

test('forwards the authenticated user-provisioning action to Apps Script', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (_url, init) => {
    requestBody = JSON.parse(init.body);
    return Response.json({ ok: true, data: { id: 'user-id', email: 'staff@example.com', roleId: 'role-id' } });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer admin-session-token' },
    body: {
      action: 'createErpUser',
      args: ['staff@example.com', 'role-id', '', 'temporary-password-long-enough'],
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'createErpUser');
  assert.equal(requestBody.accessToken, 'admin-session-token');
  assert.deepEqual(requestBody.args, ['staff@example.com', 'role-id', '', 'temporary-password-long-enough']);
});

test('requires a session token before contacting Apps Script', async () => {
  configureServer();
  let backendCalled = false;
  globalThis.fetch = async () => { backendCalled = true; return Response.json({}); };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: {},
    body: { action: 'getErpBootstrap', args: [] },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(backendCalled, false);
});

test('maps Apps Script session revocation to an unauthorized response', async () => {
  configureServer();
  globalThis.fetch = async () => Response.json({
    ok: false,
    code: 'UNAUTHENTICATED',
    error: 'Your ERP session is no longer active.',
  });
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer revoked-session-token' },
    body: { action: 'getErpBootstrap', args: [] },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.code, 'UNAUTHENTICATED');
});

test('rejects unlisted API actions before contacting Apps Script', async () => {
  configureServer();
  let backendCalled = false;
  globalThis.fetch = async () => { backendCalled = true; return Response.json({}); };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { authorization: 'Bearer session-token' },
    body: { action: 'setupMasterSpreadsheet' },
  }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Unsupported/);
  assert.equal(backendCalled, false);
});
