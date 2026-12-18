import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const configSource = await readFile(new URL('../../Config.gs', import.meta.url), 'utf8');
const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function makeSheet(headers, rows = []) {
  const values = [headers, ...rows];
  return {
    headers,
    headerMap: Object.fromEntries(headers.map((header, index) => [header, index + 1])),
    getLastRow: () => values.length,
    getLastColumn: () => headers.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map((valueRow) => valueRow.slice(column - 1, column - 1 + columnCount)),
    }),
  };
}

function createOperationsContext({ role = 'ADMIN', sheets = {}, permissions } = {}) {
  const spreadsheet = { getSheetByName: (name) => sheets[name] || null };
  const context = {
    getIdentity_: () => 'admin@example.com',
    getRoleProfile_: () => ({ role, roleId: 'role-id' }),
    getPermissionSnapshot_: () => permissions || { read: ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders'] },
    requireModuleAccess_: (moduleName, operation) => {
      if (moduleName !== 'Sales_Order_Items' || operation !== 'create') throw new Error('Unexpected permission request.');
      return { email: 'admin@example.com' };
    },
    getSpreadsheet_: () => spreadsheet,
    getHeaderMap_: (sheet) => sheet.headerMap,
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'UTC' },
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  return context;
}

function sampleSheets({ includeItem = true, unitCost = 400 } = {}) {
  const sheets = {
    D2C_Orders: makeSheet(
      ['ID', 'Order_Number', 'Order_Date', 'Status'],
      [
        ['order-1', 'D2C-001', '2026-03-15', 'DELIVERED'],
        ['order-2', 'D2C-002', '2026-03-16', 'PENDING'],
      ],
    ),
    Marketplace_Orders: makeSheet(['ID', 'Order_Number', 'Order_Date', 'Status']),
    B2B_Orders: makeSheet(['ID', 'Order_Number', 'Order_Date', 'Status']),
    Sales_Order_Items: makeSheet(
      ['ID', 'Order_Module', 'Order_ID', 'Quantity', 'Unit_Sale_Price', 'Unit_Cost_Price', 'Discount_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee', 'Refund_Amount'],
      includeItem ? [['line-1', 'D2C_Orders', 'order-1', 2, 1000, unitCost, 100, 150, 50, 20, 0]] : [],
    ),
    Expenses: makeSheet(
      ['ID', 'Expense_Date', 'Amount'],
      [
        ['expense-1', '2026-03-10', 100],
        ['expense-2', '2026-02-10', 500],
      ],
    ),
    Products: makeSheet(
      ['ID', 'SKU', 'Product_Name', 'Cost_Price'],
      [
        ['product-1', 'MLX-1', 'Sample shirt', 400],
        ['product-2', 'MLX-2', 'Missing cost', 0],
      ],
    ),
    Product_Images: makeSheet(
      ['ID', 'Product_ID', 'Purpose', 'File_ID', 'Version_Number'],
      [['image-1', 'product-1', 'product', 'drive-file-1', 1]],
    ),
  };
  return sheets;
}

test('monthly P&L counts delivered orders and subtracts tax, costs, fees, and dated expenses', () => {
  const context = createOperationsContext({ sheets: sampleSheets() });
  const report = JSON.parse(JSON.stringify(context.getMonthlyProfitAndLoss('2026-03')));

  assert.equal(report.recognizedOrders, 1);
  assert.equal(report.itemizedOrders, 1);
  assert.equal(report.unitemizedOrders, 0);
  assert.equal(report.grossSales, 2000);
  assert.equal(report.netSales, 1750);
  assert.equal(report.costOfGoodsSold, 800);
  assert.equal(report.grossProfit, 950);
  assert.equal(report.platformFees, 50);
  assert.equal(report.courierFees, 20);
  assert.equal(report.otherExpenses, 100);
  assert.equal(report.netProfit, 780);
  assert.equal(report.isComplete, true);
});

test('monthly P&L withholds profit when delivered orders lack item or cost data', () => {
  const noItems = createOperationsContext({ sheets: sampleSheets({ includeItem: false }) });
  const missingItemsReport = JSON.parse(JSON.stringify(noItems.getMonthlyProfitAndLoss('2026-03')));
  assert.equal(missingItemsReport.unitemizedOrders, 1);
  assert.equal(missingItemsReport.netProfit, null);
  assert.equal(missingItemsReport.isComplete, false);

  const noCost = createOperationsContext({ sheets: sampleSheets({ unitCost: '' }) });
  const missingCostReport = JSON.parse(JSON.stringify(noCost.getMonthlyProfitAndLoss('2026-03')));
  assert.equal(missingCostReport.linesMissingCost, 1);
  assert.equal(missingCostReport.netProfit, null);
  assert.equal(missingCostReport.isComplete, false);
});

test('monthly P&L is restricted to administrators', () => {
  const context = createOperationsContext({ role: 'SALES_EXECUTIVE', sheets: sampleSheets() });
  assert.throws(() => context.getMonthlyProfitAndLoss('2026-03'), /administrators only/);
});

test('monthly P&L withholds profit when an expense has no valid accounting date', () => {
  const sheets = sampleSheets();
  sheets.Expenses = makeSheet(
    ['ID', 'Expense_Date', 'Amount'],
    [['expense-1', '', 100]],
  );
  const context = createOperationsContext({ sheets });
  const report = JSON.parse(JSON.stringify(context.getMonthlyProfitAndLoss('2026-03')));

  assert.equal(report.invalidExpenses, 1);
  assert.equal(report.netProfit, null);
  assert.equal(report.isComplete, false);
});

test('order item options include only orders the role can read and safe product labels', () => {
  const context = createOperationsContext({
    role: 'ECOMMERCE_EXECUTIVE',
    permissions: { read: ['D2C_Orders', 'Marketplace_Orders'] },
    sheets: sampleSheets(),
  });
  const options = JSON.parse(JSON.stringify(context.getSalesOrderItemOptions()));

  assert.deepEqual(options.orderModules, ['D2C_Orders', 'Marketplace_Orders']);
  assert.deepEqual(options.orders.map((order) => order.id), ['order-1', 'order-2']);
  assert.deepEqual(options.products, [{
    id: 'product-1',
    sku: 'MLX-1',
    name: 'Sample shirt',
    imageUrl: 'https://drive.google.com/thumbnail?id=drive-file-1&sz=w480',
  }]);
});
