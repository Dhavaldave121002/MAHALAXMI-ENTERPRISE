export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).end();
  }

  const expectedSecret = process.env.ERP_MCP_SECRET;
  const authHeader = req.headers.authorization || '';
  const queryKey = typeof req.query?.key === 'string' ? req.query.key : '';
  if (!expectedSecret || (authHeader !== `Bearer ${expectedSecret}` && queryKey !== expectedSecret)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, server: 'mahalaxmi-erp-mcp', version: '1.0.0' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const body = req.body || {};
  const { id = null, method, params = {} } = body;

  if (method && method.startsWith('notifications/')) {
    return res.status(202).end();
  }

  if (method === 'ping') {
    return res.status(200).json({ jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'prompts/list') {
    return res.status(200).json({ jsonrpc: '2.0', id, result: { prompts: [] } });
  }

  if (method === 'resources/list') {
    return res.status(200).json({ jsonrpc: '2.0', id, result: { resources: [] } });
  }

  if (method === 'initialize') {
    return res.status(200).json({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'mahalaxmi-erp-mcp', version: '1.0.0' },
      },
    });
  }

  if (method === 'tools/list') {
    return res.status(200).json({
      jsonrpc: '2.0',
      id,
      result: {
        tools: [
          {
            name: 'erp_list_records',
            description: 'List records from an authorized Mahalaxmi ERP sheet (e.g. Sales_Orders, Leads, Products, Tasks, Employees).',
            inputSchema: {
              type: 'object',
              properties: {
                sheetName: { type: 'string' },
                pageSize: { type: 'number' },
              },
              required: ['sheetName'],
            },
          },
          {
            name: 'erp_save_record',
            description: 'Create or update a record in Mahalaxmi ERP.',
            inputSchema: {
              type: 'object',
              properties: {
                sheetName: { type: 'string' },
                data: { type: 'object' },
              },
              required: ['sheetName', 'data'],
            },
          },
          {
            name: 'erp_bulk_import',
            description: 'Bulk import multiple records (e.g. Leads, Customers, Products) into a Mahalaxmi ERP sheet.',
            inputSchema: {
              type: 'object',
              properties: {
                sheetName: { type: 'string' },
                records: { type: 'array', items: { type: 'object' } },
              },
              required: ['sheetName', 'records'],
            },
          },
        ],
      },
    });
  }

  if (method === 'tools/call') {
    const webappUrl = process.env.APPS_SCRIPT_WEBAPP_URL;
    const proxyToken = process.env.APPS_SCRIPT_PROXY_TOKEN || '';
    if (!webappUrl || !proxyToken) {
      return res.status(500).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: 'Server missing APPS_SCRIPT_WEBAPP_URL or APPS_SCRIPT_PROXY_TOKEN' },
      });
    }

    const toolName = params.name;
    const args = params.arguments || {};
    let action = '';
    let payloadArgs = [];

    if (toolName === 'erp_bulk_import') {
      const records = Array.isArray(args.records) ? args.records : [];
      let imported = 0;
      const errors = [];
      for (let i = 0; i < records.length; i += 1) {
        try {
          const upstream = await fetch(webappUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({
              proxyToken,
              action: 'mcpServiceSave',
              args: [{ sheetName: args.sheetName, data: records[i], idempotencyKey: `mcp-bulk-${Date.now()}-${i}` }],
            }),
            redirect: 'follow',
          });
          const rawText = await upstream.text();
      let json;
      try {
        json = JSON.parse(rawText);
      } catch {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Upstream HTTP ${upstream.status}: ${rawText.slice(0, 300)}` }],
          },
        });
      }
          if (json?.ok === false || json?.error) {
            errors.push({ row: i + 1, error: json.error || 'Failed' });
          } else {
            imported += 1;
          }
        } catch (e) {
          errors.push({ row: i + 1, error: e instanceof Error ? e.message : 'Network error' });
        }
      }
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ imported, failed: errors.length, errors }, null, 2) }],
        },
      });
    }

    if (toolName === 'erp_list_records') {
      action = 'mcpServiceList';
      payloadArgs = [args.sheetName, { pageSize: args.pageSize || 50 }];
    } else if (toolName === 'erp_save_record') {
      action = 'mcpServiceSave';
      payloadArgs = [{ sheetName: args.sheetName, data: args.data, idempotencyKey: `mcp-${Date.now()}` }];
    } else {
      return res.status(400).json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
      const upstream = await fetch(webappUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ proxyToken, action, args: payloadArgs }),
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      const rawText = await upstream.text();
      console.log('[MCP upstream]', { action, status: upstream.status, preview: rawText.slice(0, 200) });
      let json;
      try {
        json = JSON.parse(rawText);
      } catch {
        return res.status(200).json({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Upstream HTTP ${upstream.status}: ${rawText.slice(0, 300)}` }],
          },
        });
      }
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(json, null, 2) }],
        },
      });
    } catch (err) {
      clearTimeout(timeoutId);
      const msg = err instanceof Error ? err.message : 'Upstream error';
      console.error('[MCP upstream error]', { action, msg });
      return res.status(200).json({
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: `MCP upstream error: ${msg}` }],
        },
      });
    }
  }

  return res.status(400).json({
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Unsupported method: ${method}` },
  });
}
