import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function createSheet(headers, rows) {
  const headerMap = Object.fromEntries(headers.map((header, index) => [header, index + 1]));
  const values = [headers, ...rows];
  return {
    headers: headerMap,
    getLastRow: () => values.length,
    getLastColumn: () => headers.length,
    getRange: (startRow, startColumn, rowCount, columnCount) => ({
      getValues: () => values
        .slice(startRow - 1, startRow - 1 + rowCount)
        .map((row) => row.slice(startColumn - 1, startColumn - 1 + columnCount)),
    }),
  };
}

function loadSummary(sheets) {
  const context = {
    getHeaderMap_: (sheet) => sheet.headers,
    Session: { getScriptTimeZone: () => 'UTC' },
    Utilities: {
      formatDate: (date) => date.toISOString().slice(0, 7),
    },
  };
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  const spreadsheet = { getSheetByName: (name) => sheets[name] || null };
  return (profile) => context.getMonthlySalesTargetSummary_(profile, '2026-12', spreadsheet);
}

const ownOrderId = 'employee-own';

const summaryFor = loadSummary({
  Sales_Targets: createSheet(
    ['Target_Email', 'Target_Month', 'Target_Order_Count'],
    [
      ['exec@example.com', '2026-12', 10],
      ['peer@example.com', '2026-12', 5],
      ['exec@example.com', '2026-11', 9],
    ],
  ),
  Employees: createSheet(
    ['ID', 'Employee_Name', 'Email'],
    [
      [ownOrderId, 'E-commerce Executive', 'exec@example.com'],
      ['employee-peer', 'Sales Executive', 'peer@example.com'],
    ],
  ),
  D2C_Orders: createSheet(
    ['Employee_ID', 'Order_Date'],
    [
      [ownOrderId, '2026-12-03'],
      ['employee-peer', '2026-12-04'],
      ['exec@example.com', '2026-12-06'],
      [ownOrderId, '2026-11-30'],
    ],
  ),
  Marketplace_Orders: createSheet(
    ['Employee_ID', 'Order_Date'],
    [[ownOrderId, '2026-12-05']],
  ),
  B2B_Orders: createSheet(
    ['Employee_ID', 'Order_Date'],
    [['employee-peer', '2026-12-06']],
  ),
});

test('e-commerce dashboard shows only the current user target and counts their monthly orders', () => {
  const result = summaryFor({ role: 'ECOMMERCE_EXECUTIVE', email: 'exec@example.com' });
  assert.equal(result.month, '2026-12');
  assert.equal(result.configured, true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows)), [{
    email: 'exec@example.com',
    name: 'E-commerce Executive',
    target: 10,
    actual: 3,
    achievement: 30,
  }]);
});

test('admin dashboard includes all sales targets and per-user achievements', () => {
  const result = summaryFor({ role: 'ADMIN', email: 'admin@example.com' });
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows)), [
    { email: 'exec@example.com', name: 'E-commerce Executive', target: 10, actual: 3, achievement: 30 },
    { email: 'peer@example.com', name: 'Sales Executive', target: 5, actual: 2, achievement: 40 },
  ]);
});

test('sales targets report setup is explicitly unavailable until the sheet exists', () => {
  const summary = loadSummary({})({ role: 'ADMIN', email: 'admin@example.com' });
  assert.deepEqual(JSON.parse(JSON.stringify(summary)), {
    month: '2026-12',
    configured: false,
    rows: [],
  });
});
