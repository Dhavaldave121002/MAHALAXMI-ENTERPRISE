import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const configSource = await readFile(new URL('../../Config.gs', import.meta.url), 'utf8');
const databaseSource = await readFile(new URL('../../Database.gs', import.meta.url), 'utf8');
const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');
const authSource = await readFile(new URL('../../Auth.gs', import.meta.url), 'utf8');

function makeMemoryCache() {
  const store = new Map();
  return {
    get: (key) => store.get(key) ?? null,
    put: (key, value) => { store.set(key, String(value)); },
    remove: (key) => { store.delete(key); },
    store,
  };
}

test('saveRecord skips findRowById_ on new record inserts and batches unique field checks', () => {
  const headers = ['ID', 'Created_At', 'Updated_At', 'Employee_ID', 'PO_Number', 'Supplier_ID', 'Idempotency_Key'];
  const rows = [headers, ['existing-id', '', '', 'emp-1', 'PO-001', 'sup-1', 'key-1']];
  let findCalls = 0;
  let rangeReadCalls = 0;
  const sheet = {
    getLastRow: () => rows.length,
    getLastColumn: () => headers.length,
    getName: () => 'Purchase_Orders',
    appendRow: (values) => rows.push(values),
    getRange: (row, col, numRows, numCols) => ({
      getValues: () => {
        rangeReadCalls += 1;
        return rows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols));
      },
    }),
  };
  const context = {
    normalizeModuleName_: (n) => n,
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => Object.fromEntries(headers.map((h, i) => [h, i + 1])),
    findRowById_: () => { findCalls += 1; return 0; },
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'emp-1',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { getUuid: () => 'new-po-uuid-123456' },
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  Object.assign(context, {
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => Object.fromEntries(headers.map((h, i) => [h, i + 1])),
    findRowById_: () => { findCalls += 1; return 0; },
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'emp-1',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
  });

  const saved = context.saveRecord({
    sheetName: 'Purchase_Orders',
    record: { PO_Number: 'PO-002', Supplier_ID: 'sup-1', Idempotency_Key: 'key-2' },
  });
  assert.equal(saved.action, 'CREATE');
  assert.equal(findCalls, 0, 'new record inserts must skip findRowById_');
  assert.equal(rangeReadCalls, 1, 'multiple unique fields must be checked in a single batched read');

  assert.throws(() => context.saveRecord({
    sheetName: 'Purchase_Orders',
    record: { PO_Number: 'PO-001', Supplier_ID: 'sup-1', Idempotency_Key: 'key-3' },
  }), /PO_Number must be unique/);
});

test('readSheetRowsMemo_ reads each sheet at most once per request', () => {
  let reads = 0;
  const sheet = {
    getName: () => 'Inventory',
    getLastRow: () => 3,
    getLastColumn: () => 2,
    getRange: () => ({
      getValues: () => { reads += 1; return [['a', 1], ['b', 2]]; },
    }),
  };
  const context = { REQUEST_MEMO_: { sheetRows: {} } };
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  const first = context.readSheetRowsMemo_(sheet, 'Inventory');
  const second = context.readSheetRowsMemo_(sheet, 'Inventory');
  assert.equal(reads, 1);
  assert.equal(first, second);
});

test('bumpDataRevision_ rotates role epoch only for auth/role tables and updates data epoch', () => {
  const cache = makeMemoryCache();
  const props = new Map();
  let seq = 0;
  const context = {
    CacheService: { getScriptCache: () => cache },
    PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => props.set(k, v), getProperty: (k) => props.get(k) || '' }) },
    Utilities: { getUuid: () => `rev-${++seq}` },
  };
  vm.createContext(context);
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  context.bumpDataRevision_('Products');
  assert.equal(cache.get('erp-rev:Products'), 'rev-1');
  assert.equal(cache.get('erp-data-epoch'), 'rev-1');
  assert.equal(cache.get('erp-role-epoch'), null);

  context.bumpDataRevision_('Permissions');
  assert.equal(cache.get('erp-role-epoch'), 'rev-2');
  assert.equal(cache.get('erp-data-epoch'), 'rev-2');
});

test('Auth session cache invalidates cleanly on revoke', () => {
  const cache = makeMemoryCache();
  cache.put('erp-sid:sid-1', JSON.stringify({ email: 'a@b.com', status: 'ACTIVE', expiresAt: Date.now() + 60_000 }));
  const context = { CacheService: { getScriptCache: () => cache } };
  vm.createContext(context);
  vm.runInContext(authSource, context, { filename: 'Auth.gs' });
  context.invalidateSessionCache_('sid-1');
  assert.equal(cache.get('erp-sid:sid-1'), null);
});
