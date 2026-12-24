import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const REFRESH_COOKIE = 'mahalaxmi_erp_refresh';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react(), localApiPlugin(env)],
    build: {
      target: 'es2022',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) return 'vendor-react';
            if (id.includes('@tanstack/react-query')) return 'vendor-query';
            if (id.includes('lucide-react')) return 'vendor-icons';
            return undefined;
          },
        },
      },
    },
  };
});

function localApiPlugin(env: Record<string, string>) {
  const config = getServerConfig(env);
  const allowedActions = new Set([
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

  return {
    name: 'mahalaxmi-local-api',
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: () => void) => {
        if (req.url === '/api/auth' || req.url?.startsWith('/api/auth?')) {
          await handleAuth(req, res, config);
          return;
        }
        if (req.url === '/api/erp' || req.url?.startsWith('/api/erp?')) {
          await handleErp(req, res, config, allowedActions);
          return;
        }
        if (req.url === '/api/integrations' || req.url?.startsWith('/api/integrations?')) {
          await handleIntegrations(req, res, env);
          return;
        }
        if (req.url === '/api/assessment' || req.url?.startsWith('/api/assessment?')) {
          await handleAssessment(req, res, env);
          return;
        }
        next();
      });
    },
  };
}

function getServerConfig(env: Record<string, string>) {
  const url = String(env.GAS_API_URL || '').trim();
  const proxyToken = String(env.ERP_PROXY_TOKEN || '');
  if (!url || proxyToken.length < 32) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com' || !parsed.pathname.endsWith('/exec')) return null;
  } catch {
    return null;
  }
  return { url, proxyToken };
}

async function readJson(req: any) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, any>;
  } catch {
    return {};
  }
}

function sendJson(res: any, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function callAppsScript(config: { url: string; proxyToken: string } | null, payload: Record<string, unknown>) {
  if (!config) throw Object.assign(new Error('ERP backend is not configured.'), { code: 'AUTH_NOT_CONFIGURED' });
  const response = await fetch(config.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify({ ...payload, proxyToken: config.proxyToken }),
    cache: 'no-store',
    redirect: 'follow',
  });
  const text = await response.text();
  let result: Record<string, any>;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error('Apps Script returned an unreadable response.');
  }
  if (!response.ok || !result.ok) {
    throw Object.assign(new Error(result.error || 'Apps Script rejected the request.'), { code: String(result.code || '') });
  }
  return result.data || {};
}

async function handleAuth(req: any, res: any, config: { url: string; proxyToken: string } | null) {
  if (req.method === 'GET') {
    if (!config) return sendJson(res, 200, { configured: false });
    try {
      const status = await callAppsScript(config, { action: 'getAuthSetupStatus' });
      return sendJson(res, 200, { configured: status.configured === true });
    } catch {
      return sendJson(res, 200, { configured: false, error: 'The Google Sheets login service is unavailable.' });
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Use POST for authentication actions.' });
  }

  const body = await readJson(req);
  const action = String(body.action || '');
  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return sendJson(res, 400, { error: 'Enter a valid company email address and password.' });
    try {
      const session = await callAppsScript(config, { action: 'authenticateErpUser', email, password });
      if (!session.accessToken || !session.refreshToken || !session.email) throw new Error('Incomplete login response.');
      res.setHeader('Set-Cookie', `${REFRESH_COOKIE}=${encodeURIComponent(session.refreshToken)}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=${60 * 60 * 24 * 30}; Priority=High`);
      return sendJson(res, 200, { accessToken: session.accessToken, email: String(session.email).toLowerCase() });
    } catch (error: any) {
      if (error.code === 'INVALID_CREDENTIALS') return sendJson(res, 401, { error: 'Email or password is incorrect, or this ERP account is inactive.' });
      return sendJson(res, error.code === 'AUTH_NOT_CONFIGURED' ? 503 : 502, { error: 'The Google Sheets login service could not be reached.' });
    }
  }
  if (action === 'session') {
    if (!config) return sendJson(res, 200, { configured: false, authenticated: false });
    const cookie = String(req.headers.cookie || '')
      .split(';')
      .map((value: string) => value.trim())
      .find((value: string) => value.startsWith(`${REFRESH_COOKIE}=`));
    const refreshToken = cookie ? decodeURIComponent(cookie.slice(REFRESH_COOKIE.length + 1)) : '';
    if (!refreshToken) return sendJson(res, 200, { configured: true, authenticated: false });
    try {
      const session = await callAppsScript(config, { action: 'refreshErpSession', refreshToken });
      if (!session.authenticated || !session.accessToken || !session.refreshToken || !session.email) {
        res.setHeader('Set-Cookie', `${REFRESH_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0`);
        return sendJson(res, 200, { configured: true, authenticated: false });
      }
      res.setHeader('Set-Cookie', `${REFRESH_COOKIE}=${encodeURIComponent(session.refreshToken)}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=${60 * 60 * 24 * 30}; Priority=High`);
      return sendJson(res, 200, { configured: true, authenticated: true, accessToken: session.accessToken, email: String(session.email).toLowerCase() });
    } catch {
      return sendJson(res, 502, { error: 'The saved ERP session could not be refreshed.' });
    }
  }
  if (action === 'logout') {
    res.setHeader('Set-Cookie', `${REFRESH_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0`);
    return sendJson(res, 200, { signedOut: true });
  }
  return sendJson(res, 400, { error: 'Unsupported authentication action.' });
}

async function handleErp(req: any, res: any, config: { url: string; proxyToken: string } | null, allowedActions: Set<string>) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST for ERP API requests.' });
  }
  if (!config) return sendJson(res, 503, { error: 'ERP backend is not configured.', code: 'PENDING_CONFIGURATION' });
  const body = await readJson(req);
  const action = String(body.action || '');
  if (!allowedActions.has(action)) return sendJson(res, 400, { error: 'Unsupported ERP API action.' });
  const accessToken = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!accessToken) return sendJson(res, 401, { error: 'Sign in with your ERP email and password first.' });
  try {
    const result = await callAppsScript(config, { accessToken, action, args: Array.isArray(body.args) ? body.args : [] });
    return sendJson(res, 200, { data: result });
  } catch (error: any) {
    const status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'AUTH_NOT_CONFIGURED' ? 503 : 502;
    return sendJson(res, status, { error: error.message || 'The ERP backend could not be reached.', code: error.code || '' });
  }
}

const INTEGRATION_ENV_KEYS = [
  'GAS_API_URL',
  'ERP_PROXY_TOKEN',
  'SHOPIFY_STORE_DOMAIN',
  'SHOPIFY_CLIENT_ID',
  'SHOPIFY_CLIENT_SECRET',
  'SHOPIFY_ADMIN_ACCESS_TOKEN',
  'SHOPIFY_API_VERSION',
  'ERP_API_KEY',
  'B2B_API_BASE_URL',
  'AMAZON_SP_CLIENT_ID',
  'AMAZON_SP_CLIENT_SECRET',
  'AMAZON_SP_REFRESH_TOKEN',
  'AMAZON_SP_MARKETPLACE_ID',
  'FLIPKART_APP_ID',
  'FLIPKART_APP_SECRET',
  'MEESHO_API_KEY',
  'MEESHO_SUPPLIER_ID',
];

async function handleIntegrations(req: any, res: any, env: Record<string, string>) {
  INTEGRATION_ENV_KEYS.forEach((key) => {
    if (!process.env[key] && env[key]) process.env[key] = env[key];
  });
  const body = req.method === 'POST' ? await readJson(req) : {};
  const { default: handler } = await import('./api/integrations.js');
  const mockRes = {
    setHeader: (name: string, value: string) => res.setHeader(name, value),
    status: (code: number) => ({
      json: (payload: Record<string, unknown>) => sendJson(res, code, payload),
    }),
  };
  await handler({ method: req.method, headers: req.headers, body }, mockRes);
}

async function handleAssessment(req: any, res: any, env: Record<string, string>) {
  if (!process.env.GAS_API_URL && env.GAS_API_URL) process.env.GAS_API_URL = env.GAS_API_URL;
  if (!process.env.ERP_PROXY_TOKEN && env.ERP_PROXY_TOKEN) process.env.ERP_PROXY_TOKEN = env.ERP_PROXY_TOKEN;
  const body = req.method === 'POST' ? await readJson(req) : {};
  const { default: handler } = await import('./api/assessment.js');
  const mockRes = {
    setHeader: (name: string, value: string) => res.setHeader(name, value),
    status: (code: number) => ({
      json: (payload: Record<string, unknown>) => sendJson(res, code, payload),
    }),
  };
  await handler({ method: req.method, headers: req.headers, body }, mockRes);
}
