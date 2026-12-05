import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const databaseSource = await readFile(new URL('../../Database.gs', import.meta.url), 'utf8');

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
