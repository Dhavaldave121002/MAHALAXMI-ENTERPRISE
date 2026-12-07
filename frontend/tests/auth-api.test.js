import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import handler from '../api/auth.js';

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

function gasResponse(data, extra = {}) {
  return Response.json({ ok: true, data, ...extra });
}

test('reports Sheets authentication setup without returning server secrets', async () => {
  configureServer();
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), process.env.GAS_API_URL);
    const request = JSON.parse(init.body);
    assert.equal(request.action, 'getAuthSetupStatus');
    assert.equal(request.proxyToken, process.env.ERP_PROXY_TOKEN);
    return gasResponse({ configured: true });
  };
  const res = responseRecorder();
  await handler({ method: 'GET', headers: {} }, res);
  assert.deepEqual(res.body, { configured: true });
  assert.equal(JSON.stringify(res.body).includes(process.env.ERP_PROXY_TOKEN), false);
});

test('returns local auth configuration without a backend call when no session cookie exists', async () => {
  configureServer();
  globalThis.fetch = async () => {
    assert.fail('Apps Script should not be called without a refresh cookie.');
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { host: 'erp.example.com' },
    body: { action: 'session' },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { configured: true, authenticated: false });
});

test('reports missing auth configuration during session bootstrap', async () => {
  delete process.env.GAS_API_URL;
  delete process.env.ERP_PROXY_TOKEN;
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { host: 'erp.example.com' },
    body: { action: 'session' },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { configured: false, authenticated: false });
});

test('signs in through Apps Script and stores only the refresh token in an HttpOnly cookie', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (url, init) => {
    requestBody = JSON.parse(init.body);
    return gasResponse({
      accessToken: 'short-lived-apps-script-token',
      refreshToken: 'rotating-sheets-refresh-token',
      email: 'admin@example.com',
    });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { origin: 'https://erp.example.com', host: 'erp.example.com' },
    body: { action: 'login', email: 'ADMIN@example.com', password: 'a-strong-test-password' },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'authenticateErpUser');
  assert.equal(requestBody.email, 'admin@example.com');
  assert.equal(requestBody.password, 'a-strong-test-password');
  assert.equal(requestBody.proxyToken, process.env.ERP_PROXY_TOKEN);
  assert.deepEqual(res.body, { accessToken: 'short-lived-apps-script-token', email: 'admin@example.com' });
  assert.match(res.headers['Set-Cookie'], /HttpOnly/);
  assert.match(res.headers['Set-Cookie'], /Secure/);
  assert.match(res.headers['Set-Cookie'], /SameSite=Strict/);
  assert.doesNotMatch(JSON.stringify(res.body), /rotating-sheets-refresh-token/);
});

test('rejects cross-origin login requests before contacting Apps Script', async () => {
  configureServer();
  let backendCalled = false;
  globalThis.fetch = async () => { backendCalled = true; return gasResponse({}); };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { origin: 'https://attacker.example', host: 'erp.example.com' },
    body: { action: 'login', email: 'person@example.com', password: 'a-strong-test-password' },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(backendCalled, false);
});

test('does not disclose whether an ERP user exists after a failed sign-in', async () => {
  configureServer();
  globalThis.fetch = async () => Response.json({
    ok: false,
    code: 'INVALID_CREDENTIALS',
    error: 'Email or password is incorrect, or this ERP account is inactive.',
  });
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { host: 'erp.example.com' },
    body: { action: 'login', email: 'unknown@example.com', password: 'not-the-password' },
  }, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.body.error, /incorrect/);
  assert.doesNotMatch(res.body.error, /unknown@example\.com/);
});

test('rotates the saved Sheets session without returning its refresh token to the browser', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (url, init) => {
    requestBody = JSON.parse(init.body);
    return gasResponse({
      authenticated: true,
      accessToken: 'new-short-lived-access-token',
      refreshToken: 'rotated-refresh-token',
      email: 'staff@example.com',
    });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { host: 'erp.example.com', cookie: 'mahalaxmi_erp_refresh=old-refresh-token' },
    body: { action: 'session' },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'refreshErpSession');
  assert.equal(requestBody.refreshToken, 'old-refresh-token');
  assert.deepEqual(res.body, {
    configured: true,
    authenticated: true,
    accessToken: 'new-short-lived-access-token',
    email: 'staff@example.com',
  });
  assert.match(res.headers['Set-Cookie'], /rotated-refresh-token/);
  assert.doesNotMatch(JSON.stringify(res.body), /rotated-refresh-token/);
});

test('revokes the Apps Script session when the user signs out', async () => {
  configureServer();
  let requestBody;
  globalThis.fetch = async (url, init) => {
    requestBody = JSON.parse(init.body);
    return gasResponse({ signedOut: true });
  };
  const res = responseRecorder();
  await handler({
    method: 'POST',
    headers: { host: 'erp.example.com', cookie: 'mahalaxmi_erp_refresh=active-refresh-token' },
    body: { action: 'logout' },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(requestBody.action, 'revokeErpSession');
  assert.equal(requestBody.refreshToken, 'active-refresh-token');
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
});
