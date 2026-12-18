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
    getProductImageUrls_: () => ({ 'product-id': 'https://drive.google.com/thumbnail?id=product-image&sz=w480' }),
  });
  return context;
}

test('inventory product picker returns product image with ERP SKU and name', () => {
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
  assert.deepEqual(items, [{
    id: 'product-id',
    code: 'MLX-123',
    name: 'Sample shirt',
    imageUrl: 'https://drive.google.com/thumbnail?id=product-image&sz=w480',
  }]);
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
  assert.deepEqual(items, [{ id: 'material-id', code: 'FAB-1', name: 'Cotton fabric', imageUrl: '' }]);
});

test('product image lookup selects the latest product image and ignores non-product files', () => {
  const rows = [
    ['product-a', 'old-file', 'product', 1],
    ['product-a', 'latest-file', 'product', 2],
    ['product-a', 'category-file', 'category', 3],
  ];
  const sheet = {
    getLastRow: () => rows.length + 1,
    getLastColumn: () => 4,
    getRange: (_row, _column, rowCount) => ({ getValues: () => rows.slice(0, rowCount) }),
  };
  const context = {};
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  Object.assign(context, {
    getDashboardSheet_: () => sheet,
    getHeaderMap_: () => ({ Product_ID: 1, File_ID: 2, Purpose: 3, Version_Number: 4 }),
  });
  const result = JSON.parse(JSON.stringify(context.getProductImageUrls_({})));
  assert.deepEqual(result, {
    'product-a': 'https://drive.google.com/thumbnail?id=latest-file&sz=w480',
  });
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
