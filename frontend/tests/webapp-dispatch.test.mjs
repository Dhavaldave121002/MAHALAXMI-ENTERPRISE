import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const webAppSource = await readFile(new URL('../../WebApp.gs', import.meta.url), 'utf8');

test('Apps Script dispatches cutting report requests to the report handler', () => {
  let reportArgs;
  const context = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => 'proxy-token' }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content) => ({
        content,
        setMimeType() { return this; },
      }),
    },
    verifyErpAccessToken_: () => ({ email: 'admin@example.com' }),
    getCuttingReport: (...args) => {
      reportArgs = args;
      return { entryCount: 0 };
    },
  };
  vm.createContext(context);
  vm.runInContext(webAppSource, context, { filename: 'WebApp.gs' });

  const output = context.doPost({
    postData: {
      contents: JSON.stringify({
        proxyToken: 'proxy-token',
        accessToken: 'valid-session-token',
        action: 'getCuttingReport',
        args: ['2026-03-01', '2026-03-31'],
      }),
    },
  });

  assert.deepEqual(reportArgs, ['2026-03-01', '2026-03-31']);
  assert.deepEqual(JSON.parse(output.content), { ok: true, data: { entryCount: 0 } });
});
