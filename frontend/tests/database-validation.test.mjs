import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const databaseSource = await readFile(new URL('../../Database.gs', import.meta.url), 'utf8');
const configSource = await readFile(new URL('../../Config.gs', import.meta.url), 'utf8');

function createProductSaveContext() {
  const headers = ['ID', 'Created_At', 'Updated_At', 'Employee_ID', 'SKU', 'Product_Name', 'Category_ID', 'Description', 'Cost_Price', 'Selling_Price', 'Stock_Qty', 'Status'];
  const headerMap = Object.fromEntries(headers.map((header, index) => [header, index + 1]));
  const rows = [];
  const sheet = {
    appendRow: (values) => rows.push(values),
    getLastRow: () => rows.length + 1,
  };
  const context = {
    normalizeModuleName_: (name) => name,
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => headerMap,
    findRowById_: () => 0,
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'employee-id',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    },
    Utilities: {
      getUuid: () => '12345678-abcd-efab-cdef-1234567890ab',
    },
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  Object.assign(context, {
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => headerMap,
    findRowById_: () => 0,
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'employee-id',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
  });
  return { context, rows };
}

test('generic record writes reject stock quantities managed by the ledger', () => {
  const context = {
    normalizeModuleName_: (name) => name,
  };
  vm.createContext(context);
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  for (const sheetName of ['Products', 'Product_Variants', 'Raw_Materials']) {
    assert.throws(() => context.saveRecord({
      sheetName,
      record: { Stock_Qty: 50 },
    }), /Stock_Qty is managed by the centralized inventory ledger/);
  }
});

test('generic Users record creation is rejected to prevent accounts without credentials', () => {
  const context = {
    normalizeModuleName_: (name) => name,
  };
  vm.createContext(context);
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  assert.throws(() => context.saveRecord({
    sheetName: 'Users',
    record: { Email: 'staff@example.com', Role_ID: 'role-id', Status: 'ACTIVE' },
  }), /secure user-provisioning workflow/);
});

test('new products get an ERP SKU automatically when no SKU is provided', () => {
  const { context, rows } = createProductSaveContext();
  const result = context.saveRecord({
    sheetName: 'Products',
    record: { Product_Name: 'Sample product' },
  });

  assert.equal(result.record.SKU, 'MLX-12345678ABCDEFAB');
  assert.equal(rows[0][4], result.record.SKU);
});
