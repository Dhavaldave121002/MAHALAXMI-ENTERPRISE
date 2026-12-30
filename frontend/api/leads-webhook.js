export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed. Use GET or POST.' });
  }

  const expectedSecret = process.env.ERP_MCP_SECRET;
  const authHeader = req.headers.authorization || '';
  const queryKey = typeof req.query?.key === 'string' ? req.query.key : '';
  if (!expectedSecret || (authHeader !== `Bearer ${expectedSecret}` && queryKey !== expectedSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const webappUrl = process.env.APPS_SCRIPT_WEBAPP_URL;
  const proxyToken = process.env.APPS_SCRIPT_PROXY_TOKEN || '';
  if (!webappUrl || !proxyToken) {
    return res.status(500).json({ ok: false, error: 'Server missing APPS_SCRIPT_WEBAPP_URL or APPS_SCRIPT_PROXY_TOKEN' });
  }

  if (req.method === 'GET') {
    const pageSize = Math.min(Number(req.query?.limit) || 100, 200);
    try {
      const upstream = await fetch(webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ proxyToken, action: 'mcpServiceList', args: ['Leads', { pageSize }] }),
        redirect: 'follow',
      });
      const json = await upstream.json();
      return res.status(200).json(json);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Upstream error' });
    }
  }

  const body = req.body || {};
  const list = Array.isArray(body)
    ? body
    : Array.isArray(body.leads)
      ? body.leads
      : Array.isArray(body.records)
        ? body.records
        : [body];

  const valid = list.filter((item) => item && typeof item === 'object' && Object.keys(item).length > 0);
  if (valid.length === 0) {
    return res.status(400).json({ ok: false, error: 'No lead data provided' });
  }

  let imported = 0;
  const errors = [];
  const results = await Promise.allSettled(
    valid.map((lead, i) =>
      fetch(webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          proxyToken,
          action: 'mcpServiceSave',
          args: [{ sheetName: 'Leads', data: lead, idempotencyKey: `webhook-${Date.now()}-${i}` }],
        }),
        redirect: 'follow',
      }).then((r) => r.json()),
    ),
  );

  results.forEach((item, i) => {
    if (item.status === 'rejected') {
      errors.push({ row: i + 1, error: item.reason?.message || 'Network error' });
    } else if (item.value?.ok === false || item.value?.error) {
      errors.push({ row: i + 1, error: item.value.error || 'Failed' });
    } else {
      imported += 1;
    }
  });

  return res.status(200).json({ ok: true, imported, failed: errors.length, errors });
}
