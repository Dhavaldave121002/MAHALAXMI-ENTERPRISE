import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function makeSheet(headers, rows) {
  const values = [headers, ...rows];
  return {
    getLastRow: () => values.length,
    getLastColumn: () => headers.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map((valueRow) => valueRow.slice(column - 1, column - 1 + columnCount)),
    }),
  };
}

test('cutting report loads product images from the shared spreadsheet and aggregates by unit', () => {
  const spreadsheet = {};
  const sheets = {
    Cutting_Entries: makeSheet(
      ['ID', 'Product_ID', 'Operator_Name', 'Quantity', 'Unit', 'Entry_Date'],
      [
        ['cut-1', 'product-1', 'Operator', 2, 'pcs', '2026-03-01'],
        ['cut-2', 'product-1', 'Operator', 3, 'pcs', '2026-03-02'],
        ['cut-3', 'product-1', 'Operator', 1.5, 'kg', '2026-03-03'],
      ],
    ),
    Products: makeSheet(
      ['ID', 'SKU', 'Product_Name'],
      [['product-1', 'MLX-1', 'Sample shirt']],
    ),
  };
  const context = {};
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  Object.assign(context, {
    requireModuleAccess_: (moduleName, operation) => {
      assert.deepEqual([moduleName, operation], ['Cutting_Entries', 'read']);
    },
    getSpreadsheet_: () => spreadsheet,
    getDashboardSheet_: (providedSpreadsheet, sheetName) => {
      assert.equal(providedSpreadsheet, spreadsheet);
      return sheets[sheetName];
    },
    getHeaderMap_: (sheet) => Object.fromEntries(
      sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map((name, index) => [name, index + 1]),
    ),
    getProductImageUrls_: (providedSpreadsheet) => {
      assert.equal(providedSpreadsheet, spreadsheet);
      return { 'product-1': 'https://drive.google.com/thumbnail?id=image-1&sz=w480' };
    },
    validateCalendarDate_: (value) => assert.match(String(value), /^\d{4}-\d{2}-\d{2}$/),
  });

  const report = JSON.parse(JSON.stringify(context.getCuttingReport('2026-03-01', '2026-03-31')));
  assert.equal(report.entryCount, 3);
  assert.equal(report.productCount, 1);
  assert.deepEqual(report.totalsByUnit, [
    { unit: 'kg', quantity: 1.5 },
    { unit: 'pcs', quantity: 5 },
  ]);
  assert.deepEqual(report.products.map(({ productId, productSku, productName, imageUrl, unit, quantity }) => ({
    productId,
    productSku,
    productName,
    imageUrl,
    unit,
    quantity,
  })), [
    {
      productId: 'product-1',
      productSku: 'MLX-1',
      productName: 'Sample shirt',
      imageUrl: 'https://drive.google.com/thumbnail?id=image-1&sz=w480',
      unit: 'kg',
      quantity: 1.5,
    },
    {
      productId: 'product-1',
      productSku: 'MLX-1',
      productName: 'Sample shirt',
      imageUrl: 'https://drive.google.com/thumbnail?id=image-1&sz=w480',
      unit: 'pcs',
      quantity: 5,
    },
  ]);
});
