import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const authSource = readFileSync(new URL('../../Auth.gs', import.meta.url), 'utf8');

class MemorySheet {
  constructor(headers) {
    this.rows = [headers.slice()];
  }

  getLastRow() {
    return this.rows.length;
  }

  getLastColumn() {
    return this.rows[0].length;
  }

  getRange(row, column, numRows = 1, numColumns = 1) {
    return {
      getValue: () => this.rows[row - 1][column - 1],
      setValue: (value) => { this.rows[row - 1][column - 1] = value; },
      getValues: () => this.rows.slice(row - 1, row - 1 + numRows)
        .map((values) => values.slice(column - 1, column - 1 + numColumns)),
    };
  }

  appendRow(row) {
    this.rows.push(row.slice());
  }

  deleteRow(row) {
    this.rows.splice(row - 1, 1);
  }
}

function createAuthContext() {
  const sessionSecret = 'test-session-secret-with-at-least-thirty-two-characters';
  const passwordPepper = 'test-password-pepper-with-at-least-thirty-two-characters';
  const sheets = {
    Auth_Users: new MemorySheet([
      'Email', 'Password_Salt', 'Password_Hash', 'Failed_Attempts', 'Locked_Until', 'Created_At', 'Updated_At',
    ]),
    Auth_Sessions: new MemorySheet([
      'Session_ID', 'Email', 'Refresh_Token_Hash', 'Created_At', 'Expires_At', 'Status',
    ]),
  };
  const context = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => ({
          ERP_SESSION_SECRET: sessionSecret,
          ERP_PASSWORD_PEPPER: passwordPepper,
        })[name] || '',
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      Charset: { UTF_8: 'UTF-8' },
      getUuid: randomUUID,
      computeHmacSha256Signature: (value, key) => createHmac('sha256', key)
        .update(Buffer.isBuffer(value) ? value : String(value), 'utf8')
        .digest(),
      computeDigest: (algorithm, value) => createHash('sha256')
        .update(Buffer.isBuffer(value) ? value : String(value), 'utf8')
        .digest(),
      base64EncodeWebSafe: (value) => Buffer.from(value).toString('base64url'),
      base64DecodeWebSafe: (value) => Buffer.from(value, 'base64url'),
      newBlob: (value) => ({ getDataAsString: () => Buffer.from(value).toString('utf8') }),
    },
  });
  vm.runInContext(authSource, context);
  context.getPrivateAuthSheet_ = (name) => sheets[name];
  context.getHeaderMap_ = (sheet) => Object.fromEntries(
    sheet.rows[0].map((header, index) => [header, index + 1]),
  );
  context.findSheetRowByValue_ = (sheet, columnName, value) => {
    const column = context.getHeaderMap_(sheet)[columnName] - 1;
    const index = sheet.rows.findIndex((row, rowIndex) => rowIndex > 0 && String(row[column]) === String(value));
    return index === -1 ? 0 : index + 1;
  };
  context.getRoleProfile_ = (email) => {
    if (email === 'admin@example.com') return { role: 'ADMIN', roleId: '' };
    throw new Error('ERP user is not active.');
  };
  const salt = 'initial-per-user-salt';
  sheets.Auth_Users.appendRow([
    'admin@example.com',
    salt,
    context.derivePasswordHash_('a-strong-password-for-testing', salt, passwordPepper),
    0,
    '',
    new Date(),
    new Date(),
  ]);
  return { context, sheets };
}

test('Apps Script authenticates Sheets users, rotates refresh sessions, and revokes signed access', () => {
  const { context, sheets } = createAuthContext();
  const login = context.authenticateErpUser_('ADMIN@example.com', 'a-strong-password-for-testing');
  assert.equal(login.email, 'admin@example.com');
  assert.equal(context.verifyErpAccessToken_(login.accessToken).email, login.email);
  assert.notEqual(sheets.Auth_Sessions.rows[1][2], login.refreshToken);
  assert.equal(JSON.stringify(sheets.Auth_Users.rows).includes('a-strong-password-for-testing'), false);

  const refreshed = context.refreshErpSession_(login.refreshToken);
  assert.equal(refreshed.authenticated, true);
  assert.notEqual(refreshed.refreshToken, login.refreshToken);
  assert.equal(context.verifyErpAccessToken_(refreshed.accessToken).email, login.email);

  context.revokeErpSession_(refreshed.refreshToken);
  assert.throws(
    () => context.verifyErpAccessToken_(refreshed.accessToken),
    (error) => error.code === 'UNAUTHENTICATED',
  );
});

test('Apps Script locks a Sheets account after repeated failed password attempts', () => {
  const { context, sheets } = createAuthContext();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.throws(
      () => context.authenticateErpUser_('admin@example.com', 'incorrect-password'),
      (error) => error.code === 'INVALID_CREDENTIALS',
    );
  }
  const headers = context.getHeaderMap_(sheets.Auth_Users);
  assert.equal(sheets.Auth_Users.rows[1][headers.Failed_Attempts - 1], 5);
  assert.equal(typeof sheets.Auth_Users.rows[1][headers.Locked_Until - 1].getTime, 'function');
  assert.equal(sheets.Auth_Sessions.getLastRow(), 1);
});
