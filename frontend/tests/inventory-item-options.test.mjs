import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function createContext({ requireModuleAccess_, readLookupRows_ }) {
  const context = {};
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  Object.assign(context, {
    requireModuleAccess_,
    getSpreadsheet_: () => ({}),
    readLookupRows_,
  });
  return context;
}

test('inventory item picker returns only product ID, ERP SKU, and name', () => {
  let requiredAccess;
  const context = createContext({
    requireModuleAccess_: (moduleName, operation) => { requiredAccess = [moduleName, operation]; },
    readLookupRows_: (_spreadsheet, sheetName, fields) => {
      assert.equal(sheetName, 'Products');
      assert.equal(JSON.stringify(fields), JSON.stringify(['SKU', 'Product_Name']));
      return {
        'product-id': { SKU: 'MLX-123', Product_Name: 'Sample shirt', Cost_Price: 25 },
      };
    },
  });

  const items = JSON.parse(JSON.stringify(context.getInventoryItemOptions('PRODUCT')));
  assert.deepEqual(requiredAccess, ['Inventory_Transactions', 'create']);
  assert.deepEqual(items, [{ id: 'product-id', code: 'MLX-123', name: 'Sample shirt' }]);
});

test('inventory item picker uses raw material codes and names', () => {
  const context = createContext({
    requireModuleAccess_: () => {},
    readLookupRows_: (_spreadsheet, sheetName, fields) => {
      assert.equal(sheetName, 'Raw_Materials');
      assert.equal(JSON.stringify(fields), JSON.stringify(['Material_Code', 'Material_Name']));
      return {
        'material-id': { Material_Code: 'FAB-1', Material_Name: 'Cotton fabric' },
      };
    },
  });
  const items = JSON.parse(JSON.stringify(context.getInventoryItemOptions('RAW_MATERIAL')));
  assert.deepEqual(items, [{ id: 'material-id', code: 'FAB-1', name: 'Cotton fabric' }]);
});

test('inventory item picker blocks users without inventory permission', () => {
  let readAttempted = false;
  const context = createContext({
    requireModuleAccess_: () => { throw new Error('Inventory access denied.'); },
    readLookupRows_: () => { readAttempted = true; return {}; },
  });

  assert.throws(() => context.getInventoryItemOptions('RAW_MATERIAL'), /Inventory access denied/);
  assert.equal(readAttempted, false);
  assert.throws(() => context.getInventoryItemOptions('UNKNOWN'), /valid inventory item type/);
});
