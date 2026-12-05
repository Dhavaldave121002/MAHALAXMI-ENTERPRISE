import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const securitySource = await readFile(new URL('../../Security.gs', import.meta.url), 'utf8');

function snapshotFor(rolePolicy) {
  const context = {
    DATA_SCHEMAS: {
      Products: [], Production_Batches: [], Production_Entries: [], Inventory: [], Audit_Logs: [], File_Metadata: [],
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => key === 'ROLE_PERMISSIONS_JSON' ? JSON.stringify(rolePolicy) : '',
      }),
    },
    getSpreadsheet_: () => ({ getSheetByName: () => null }),
    getHeaderMap_: () => ({}),
    isPermissionEnabled_: () => false,
  };
  vm.createContext(context);
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });
  return context.getPermissionSnapshot_({ role: 'SUPERVISOR', roleId: '' });
}

test('create-only role grants do not grant update access', () => {
  const permissions = snapshotFor({ SUPERVISOR: { read: ['Production_Entries'], create: ['Production_Entries'] } });
  assert.deepEqual(Array.from(permissions.create), ['Production_Entries']);
  assert.deepEqual(Array.from(permissions.update), []);
  assert.deepEqual(Array.from(permissions.write), ['Production_Entries']);
});

test('legacy write grants remain compatible and give both CRUD operations', () => {
  const permissions = snapshotFor({ SUPERVISOR: { read: ['Production_Entries'], write: ['Production_Entries'] } });
  assert.deepEqual(Array.from(permissions.create), ['Production_Entries']);
  assert.deepEqual(Array.from(permissions.update), ['Production_Entries']);
  assert.deepEqual(Array.from(permissions.write), ['Production_Entries']);
});

test('admin roles use dedicated inventory operations instead of generic inventory writes', () => {
  const context = {
    DATA_SCHEMAS: { Products: [], Product_Variants: [], Raw_Materials: [], Inventory: [], Product_Images: [], File_Metadata: [], Audit_Logs: [], Inventory_Transactions: [] },
  };
  vm.createContext(context);
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });
  const permissions = context.getPermissionSnapshot_({ role: 'ADMIN', roleId: '' });
  assert.equal(permissions.write.includes('Products'), true);
  assert.equal(permissions.write.includes('Raw_Materials'), true);
  assert.equal(permissions.write.includes('Inventory'), false);
  assert.equal(permissions.write.includes('Inventory_Transactions'), true);
});
