const MAX_FILE_BYTES = 2.5 * 1024 * 1024;
const MAX_JSON_BODY_BYTES = 256 * 1024;
const SLOW_REQUEST_LOG_THRESHOLD_MS = 10_000;
const UPSTREAM_TIMEOUT_MS = 27_000;
const ERP_RATE_WINDOW_MS = 60_000;
const ERP_RATE_MAX = 240;
const erpRateStore = new Map();

const ALLOWED_ACTIONS = new Set([
  'getErpBootstrap',
  'getDashboardSnapshot',
  'getBusinessAlerts',
  'getCuttingReport',
  'getWorkerEarningsReport',
  'getGstSummary',
  'lookupBundleByCode',
  'getMonthlyAccountingRecords',
  'getMonthlyProfitAndLoss',
  'getSalesOrderItemOptions',
  'getProductionProductOptions',
  'getModuleReferenceOptions',
  'getSystemStatus',
  'listRecords',
  'searchRecords',
  'getRecord',
  'saveRecord',
  'convertLeadToCustomer',
  'deleteRecord',
  'createErpUser',
  'uploadFile',
  'searchFiles',
  'getAuthorizedFilePreview',
  'getProductLabelDownloads',
  'getAuthorizedLabelPdf',
  'getInventoryItemOptions',
  'postInventoryMovement',
  'releaseQcStock',
  'sendErpEmail',
  'sendDailySummaryEmail',
  'scheduleErpMeeting',
  'cancelErpMeeting',
  'deleteErpMeetingRecord',
  'listUpcomingErpMeetings',
  'getMeetingContactOptions',
  'createInterviewAssessment',
  'listInterviewAssessments',
]);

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
    return res.status(405).json({ error: 'Use POST for ERP API requests.' });
  }
  if (!isSameOriginRequest(req)) {
    return res.status(403).json({ error: 'Cross-origin ERP API requests are not allowed.' });
  }
  if (isRateLimited(erpRateStore, getClientRateKey(req), ERP_RATE_MAX, ERP_RATE_WINDOW_MS)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many ERP requests. Please wait a moment and retry.' });
  }

  let config;
  try {
    config = getServerConfig();
  } catch {
    return res.status(503).json({
      error: 'ERP backend is not configured. Set GAS_API_URL and ERP_PROXY_TOKEN in Vercel.',
      code: 'PENDING_CONFIGURATION',
    });
  }
  if (!config) {
    return res.status(503).json({
      error: 'ERP backend is not configured. Set GAS_API_URL and ERP_PROXY_TOKEN in Vercel.',
      code: 'PENDING_CONFIGURATION',
    });
  }

  const action = String(req.body?.action || '');
  const args = Array.isArray(req.body?.args) ? req.body.args : [];
  if (!ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ error: 'Unsupported ERP API action.' });
  }
  if (action === 'uploadFile') {
    const upload = args[0];
    if (!upload || typeof upload.base64Data !== 'string') {
      return res.status(400).json({ error: 'A valid upload payload is required.' });
    }
    if (upload.base64Data.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8) {
      return res.status(413).json({ error: 'Vercel uploads are limited to 2.5 MB per file.' });
    }
  } else {
    const bodySize = Buffer.byteLength(JSON.stringify(args), 'utf8');
    if (bodySize > MAX_JSON_BODY_BYTES) {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
  }

  const accessToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!accessToken || accessToken.length > 4096) {
    return res.status(401).json({ error: 'Sign in with your ERP email and password first.' });
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        proxyToken: config.proxyToken,
        accessToken,
        action,
        args,
      }),
      redirect: 'follow',
      cache: 'no-store',
      signal: controller.signal,
    });
    const durationMs = Date.now() - startedAt;
    if (durationMs >= SLOW_REQUEST_LOG_THRESHOLD_MS) {
      console.warn('Slow ERP API request:', { action, durationMs, status: upstream.status });
    }
    const responseText = await upstream.text();
    let response;
    try {
      response = JSON.parse(responseText);
    } catch {
      throw new Error('Apps Script returned an unreadable response. Check the web app deployment and URL.');
    }
    if (!upstream.ok || !response.ok) {
      const code = String(response.code || '');
      const status = code === 'UNAUTHENTICATED' ? 401
        : code === 'AUTH_NOT_CONFIGURED' ? 503
          : upstream.ok ? 400 : 502;
      return res.status(status).json({
        error: response.error || 'The Apps Script backend rejected the request.',
        code,
      });
    }
    return res.status(200).json({ data: response.data });
  } catch (error) {
    const timedOut = error?.name === 'AbortError';
    console.error('ERP API request failed:', {
      action,
      durationMs: Date.now() - startedAt,
      error: timedOut ? 'Upstream request timed out' : (error instanceof Error ? error.message : 'Unknown error'),
    });
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut
        ? 'The ERP backend timed out. If saving data, refresh and verify before retrying.'
        : (error instanceof Error ? error.message : 'The ERP backend could not be reached.'),
      code: timedOut ? 'UPSTREAM_TIMEOUT' : undefined,
    });
  } finally {
    clearTimeout(timeout);
  }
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

function getServerConfig() {
  const url = String(process.env.GAS_API_URL || '').trim();
  const proxyToken = String(process.env.ERP_PROXY_TOKEN || '');
  if (!url || proxyToken.length < 32) return null;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !parsed.pathname.endsWith('/exec')) {
    throw new Error('Invalid Apps Script deployment URL.');
  }
  return { url: parsed.toString(), proxyToken };
}
