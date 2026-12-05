import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const webAppSource = await readFile(new URL('../../WebApp.gs', import.meta.url), 'utf8');

test('Apps Script dispatches user provisioning only with a verified session identity', () => {
  let createdUser;
  let output;
  const context = {
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (name) => name === 'ERP_PROXY_TOKEN' ? 'proxy-secret' : '' }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text) => {
        output = JSON.parse(text);
        return { setMimeType() { return this; } };
      },
    },
    verifyErpAccessToken_: (token) => {
      assert.equal(token, 'valid-admin-session');
      return { email: 'admin@example.com' };
    },
    createErpUser: (...args) => {
      assert.equal(context.ERP_PROXY_IDENTITY, 'admin@example.com');
      createdUser = args;
      return { id: 'user-id', email: args[0], roleId: args[1] };
    },
  };
  vm.createContext(context);
  vm.runInContext(webAppSource, context, { filename: 'WebApp.gs' });

  context.doPost({
    postData: {
      contents: JSON.stringify({
        proxyToken: 'proxy-secret',
        accessToken: 'valid-admin-session',
        action: 'createErpUser',
        args: ['staff@example.com', 'role-id', '', 'temporary-password-long-enough'],
      }),
    },
  });

  assert.deepEqual(createdUser, ['staff@example.com', 'role-id', '', 'temporary-password-long-enough']);
  assert.equal(output.ok, true);
  assert.equal(output.data.email, 'staff@example.com');
});
