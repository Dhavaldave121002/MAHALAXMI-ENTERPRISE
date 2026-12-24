const REFRESH_COOKIE = 'mahalaxmi_erp_refresh';
const REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const AUTH_TIMEOUT_MS = 27_000;
const LOGIN_RATE_WINDOW_MS = 60_000;
const LOGIN_RATE_MAX = 20;
const SESSION_RATE_MAX = 60;
const LOGOUT_RATE_MAX = 30;
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const loginAttempts = new Map();
const sessionAttempts = new Map();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  if (req.method === 'GET') {
    if (isRateLimited(sessionAttempts, getClientRateKey(req), SESSION_RATE_MAX, LOGIN_RATE_WINDOW_MS)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    }
    try {
      if (!getServerConfig()) return res.status(200).json({ configured: false });
      const status = await callAppsScript({ action: 'getAuthSetupStatus' });
      return res.status(200).json({ configured: status.configured === true });
    } catch (error) {
      return res.status(error.code === 'AUTH_NOT_CONFIGURED' ? 200 : 502).json({
        configured: false,
        error: 'The Google Sheets login service is unavailable. Check the Apps Script deployment and server configuration.',
      });
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Use POST for authentication actions.' });
  }
  if (!isSameOriginRequest(req)) return res.status(403).json({ error: 'Cross-origin authentication requests are not allowed.' });

  if (Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8') > MAX_AUTH_BODY_BYTES) {
    return res.status(413).json({ error: 'Authentication request payload is too large.' });
  }
  const action = String(req.body?.action || '');
  if (action === 'login') return login(req, res);
  if (action === 'session') {
    if (isRateLimited(sessionAttempts, getClientRateKey(req), SESSION_RATE_MAX, LOGIN_RATE_WINDOW_MS)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Too many session refresh requests. Please wait a moment.' });
    }
    return refreshSession(req, res);
  }
  if (action === 'logout') {
    if (isRateLimited(sessionAttempts, getClientRateKey(req), LOGOUT_RATE_MAX, LOGIN_RATE_WINDOW_MS)) {
      res.setHeader('Retry-After', '60');
      return res.status(429).json({ error: 'Too many sign-out requests. Please wait a moment.' });
    }
    return logout(req, res);
  }
  return res.status(400).json({ error: 'Unsupported authentication action.' });
}

async function login(req, res) {
  const clientKey = getClientRateKey(req);
  if (isRateLimited(loginAttempts, clientKey, LOGIN_RATE_MAX, LOGIN_RATE_WINDOW_MS)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute and try again.' });
  }
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!email || password.length < 1 || password.length > 256) {
    return res.status(400).json({ error: 'Enter a valid company email address and password.' });
  }
  try {
    const session = await callAppsScript({ action: 'authenticateErpUser', email, password });
    if (!session.accessToken || !session.refreshToken || !session.email) {
      throw new Error('The Apps Script login response was incomplete.');
    }
    setRefreshCookie(res, session.refreshToken);
    return res.status(200).json({
      accessToken: session.accessToken,
      email: String(session.email).toLowerCase(),
    });
  } catch (error) {
    if (error.code === 'INVALID_CREDENTIALS') {
      return res.status(401).json({ error: 'Email or password is incorrect, or this ERP account is inactive.' });
    }
    return res.status(error.code === 'AUTH_NOT_CONFIGURED' ? 503 : 502).json({
      error: error.code === 'AUTH_NOT_CONFIGURED'
        ? 'Set up the master Google Sheet and Apps Script authentication settings before signing in.'
        : 'The Google Sheets login service could not be reached. Please try again.',
    });
  }
}

async function refreshSession(req, res) {
  try {
    if (!getServerConfig()) return res.status(200).json({ configured: false, authenticated: false });
  } catch {
    return res.status(502).json({ error: 'The saved ERP session could not be refreshed. Check the Apps Script connection or server configuration.' });
  }
  const refreshToken = getCookie(req, REFRESH_COOKIE);
  if (!refreshToken) return res.status(200).json({ configured: true, authenticated: false });
  try {
    const session = await callAppsScript({ action: 'refreshErpSession', refreshToken });
    if (!session.authenticated || !session.accessToken || !session.refreshToken || !session.email) {
      clearRefreshCookie(res);
      return res.status(200).json({ configured: true, authenticated: false });
    }
    setRefreshCookie(res, session.refreshToken);
    return res.status(200).json({
      configured: true,
      authenticated: true,
      accessToken: session.accessToken,
      email: String(session.email).toLowerCase(),
    });
  } catch (error) {
    return res.status(error.code === 'AUTH_NOT_CONFIGURED' ? 503 : 502).json({
      error: 'The saved ERP session could not be refreshed. Check the Apps Script connection or sign in again.',
    });
  }
}

async function logout(req, res) {
  const refreshToken = getCookie(req, REFRESH_COOKIE);
  clearRefreshCookie(res);
  if (!refreshToken) return res.status(200).json({ signedOut: true });
  try {
    await callAppsScript({ action: 'revokeErpSession', refreshToken });
    return res.status(200).json({ signedOut: true });
  } catch (error) {
    return res.status(502).json({ error: 'The session cookie was cleared, but the backend could not confirm session revocation.' });
  }
}

async function callAppsScript(payload) {
  const config = getServerConfig();
  if (!config) {
    const error = new Error('ERP Apps Script connection is not configured.');
    error.code = 'AUTH_NOT_CONFIGURED';
    throw error;
  }
  const { url, proxyToken } = config;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);
  let response;
  let responseText;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ ...payload, proxyToken }),
      cache: 'no-store',
      redirect: 'follow',
      signal: controller.signal,
    });
    responseText = await response.text();
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutError = new Error('The authentication service timed out. Please retry.');
      timeoutError.code = 'AUTH_TIMEOUT';
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  let result;
  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error('Apps Script returned an unreadable response. Check the web app URL and deployment.');
  }
  if (!response.ok || !result.ok) {
    const error = new Error(result.error || 'Apps Script rejected the authentication request.');
    error.code = String(result.code || '');
    throw error;
  }
  return result.data || {};
}

function getServerConfig() {
  const url = String(process.env.GAS_API_URL || '').trim();
  const proxyToken = String(process.env.ERP_PROXY_TOKEN || '');
  if (!url || proxyToken.length < 32) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('GAS_API_URL must be a valid HTTPS Apps Script URL.');
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !parsed.pathname.endsWith('/exec')) {
    throw new Error('GAS_API_URL must be the HTTPS Apps Script web app URL ending in /exec.');
  }
  return { url: parsed.toString(), proxyToken };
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
      for (const [storedKey, storedValue] of store.entries()) {
        if (storedValue.resetAt <= now) store.delete(storedKey);
      }
      if (store.size >= 512) {
        const firstKey = store.keys().next().value;
        if (firstKey) store.delete(firstKey);
      }
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > maxRequests;
}

function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function getCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';');
  const entry = cookies.map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(`${name}=`));
  if (!entry) return '';
  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return '';
  }
}

function setRefreshCookie(res, refreshToken) {
  const cookie = `${REFRESH_COOKIE}=${encodeURIComponent(refreshToken)}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=${REFRESH_COOKIE_MAX_AGE}; Priority=High`;
  res.setHeader('Set-Cookie', cookie);
}

function clearRefreshCookie(res) {
  res.setHeader('Set-Cookie', `${REFRESH_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0; Priority=High`);
}
