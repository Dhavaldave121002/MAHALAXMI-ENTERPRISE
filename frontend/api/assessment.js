const TIMEOUT_MS = 27_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 40;
const MAX_BODY_BYTES = 32 * 1024;
const rateStore = new Map();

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

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST for assessment requests.' });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: 'Cross-origin assessment requests are not allowed.' });
  }
  if (isRateLimited(rateStore, getClientRateKey(req), RATE_MAX, RATE_WINDOW_MS)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many requests. Please wait a minute and retry.' });
  }
  if (Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8') > MAX_BODY_BYTES) {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }

  let config;
  try {
    config = getServerConfig();
  } catch {
    return res.status(503).json({ error: 'Assessment service is not configured.' });
  }
  if (!config) return res.status(503).json({ error: 'Assessment service is not configured.' });

  const action = String(req.body?.action || '');
  const token = String(req.body?.token || '').trim();
  if (action !== 'getPublicAssessment' && action !== 'submitPublicAssessment' && action !== 'getPublicMeeting') {
    return res.status(400).json({ error: 'Unsupported assessment action.' });
  }
  if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) {
    return res.status(400).json({ error: 'Invalid assessment token.' });
  }

  const upstreamPayload = {
    proxyToken: config.proxyToken,
    action,
    token,
    ...(action === 'submitPublicAssessment'
      ? {
          answers: req.body?.answers && typeof req.body.answers === 'object' && !Array.isArray(req.body.answers)
            ? req.body.answers
            : {},
          tabSwitches: Math.max(0, Math.min(999, Math.round(Number(req.body?.tabSwitches) || 0))),
        }
      : {}),
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(upstreamPayload),
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
    const text = await upstream.text();
    let response;
    try {
      response = JSON.parse(text);
    } catch {
      throw new Error('Assessment backend returned an unreadable response.');
    }
    if (!upstream.ok || !response.ok) {
      return res.status(upstream.ok ? 400 : 502).json({
        error: response.error || 'Assessment request failed.',
      });
    }
    return res.status(200).json({ data: response.data });
  } catch (error) {
    const timedOut = error?.name === 'AbortError';
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut
        ? 'Assessment service timed out. Please retry.'
        : (error instanceof Error ? error.message : 'Assessment service could not be reached.'),
    });
  } finally {
    clearTimeout(timeout);
  }
}

function getServerConfig() {
  const url = String(process.env.GAS_API_URL || '').trim();
  const proxyToken = String(process.env.ERP_PROXY_TOKEN || '');
  if (!url || proxyToken.length < 32) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !parsed.pathname.endsWith('/exec')) {
    throw new Error('Invalid Apps Script URL.');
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
