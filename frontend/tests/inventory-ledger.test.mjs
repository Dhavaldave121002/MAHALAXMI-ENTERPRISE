import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { afterEach, test } from 'node:test';
import vm from 'node:vm';

const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function createSheet(headers, records = []) {
  const rows = [headers, ...records.map((record) => headers.map((header) => record[header] ?? ''))];
  return {
    headers,
    rows,
    getLastRow() { return rows.length; },
    getLastColumn() { return headers.length; },
    getRange(row, column, rowCount = 1, columnCount = 1) {
      return {
        getValues() {
          return rows.slice(row - 1, row - 1 + rowCount).map((current) => current.slice(column - 1, column - 1 + columnCount));
        },
        getValue() { return rows[row - 1]?.[column - 1]; },
        setValues(values) {
          values.forEach((current, index) => {
            rows[row - 1 + index] = current.slice();
          });
        },
        createTextFinder(value) {
          let exact = false;
          const finder = {
            matchEntireCell() { exact = true; return finder; },
            matchCase() { return finder; },
            findNext() {
              const found = finder.findAll();
              return found[0] || null;
            },
            findAll() {
              const found = [];
              for (let index = row - 1; index < rows.length; index += 1) {
                const cell = String(rows[index][column - 1] ?? '');
                const needle = String(value);
                if (exact ? cell === needle : cell.includes(needle)) found.push({ getRow: () => index + 1 });
              }
              return found;
            },
          };
          return finder;
        },
      };
    },
    appendRow(row) { rows.push(row.slice()); },
    deleteRow(row) { rows.splice(row - 1, 1); },
  };
}

function makeOperationsHarness() {
  let uuid = 0;
  const common = ['ID', 'Created_At', 'Updated_At', 'Employee_ID'];
  const transactionHeaders = common.concat([
    'Item_Type', 'Item_ID', 'Batch_ID', 'Location', 'Transaction_Type', 'Quantity',
    'Quantity_Delta', 'Balance_After', 'Reserved_Delta', 'Reserved_After',
    'Source_Module', 'Source_ID', 'Idempotency_Key', 'QC_Status',
  ]);
  const balanceHeaders = common.concat(['Item_Type', 'Item_ID', 'Location', 'Quantity', 'Reserved_Quantity', 'Last_Transaction_ID', 'Status']);
  const basicHeaders = common;
  const sheets = {
    Products: createSheet(basicHeaders, [{ ID: 'product-1' }]),
    Sales_Orders: createSheet(basicHeaders, [{ ID: 'sales-1' }]),
    Stock_Transfers: createSheet(common.concat(['From_Location', 'To_Location', 'Item_Type', 'Item_ID', 'Quantity', 'Status']), [{
      ID: 'transfer-1', From_Location: 'FINISHED', To_Location: 'WAREHOUSE_B',
      Item_Type: 'PRODUCT', Item_ID: 'product-1', Quantity: 2, Status: 'APPROVED',
    }]),
    Raw_Materials: createSheet(basicHeaders, [{ ID: 'material-1' }]),
    Production_Batches: createSheet(basicHeaders, [{ ID: 'batch-1' }]),
    QC_Inspections: createSheet(common.concat(['Batch_ID', 'Product_ID', 'Result', 'Pass_Qty', 'Reject_Qty']), [{
      ID: 'qc-1', Batch_ID: 'batch-1', Product_ID: 'product-1', Result: 'PARTIAL_PASS', Pass_Qty: 5, Reject_Qty: 2,
    }]),
    Inventory: createSheet(balanceHeaders),
    Inventory_Transactions: createSheet(transactionHeaders),
  };
  let auditShouldFail = false;
  const context = {
    Utilities: { getUuid: () => `uuid-${++uuid}` },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    getDataSheet_: (name) => {
      if (!sheets[name]) throw new Error(`Unknown sheet ${name}`);
      return sheets[name];
    },
    getHeaderMap_: (sheet) => Object.fromEntries(sheet.headers.map((header, index) => [header, index + 1])),
    findRowById_: (sheet, id) => {
      const index = sheet.headers.indexOf('ID');
      const row = sheet.rows.findIndex((values, rowIndex) => rowIndex > 0 && String(values[index]) === String(id));
      return row === -1 ? 0 : row + 1;
    },
    getRowObject_: (sheet, row, headers) => Object.fromEntries(Object.keys(headers).map((name) => [name, sheet.rows[row - 1][headers[name] - 1]])),
    serializeRecord_: (record) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value])),
    requireModuleAccess_: () => ({ email: 'admin@example.com', role: 'ADMIN' }),
    requireRecordExists_: (sheetName, id) => {
      const sheet = sheets[sheetName];
      if (!sheet || !context.findRowById_(sheet, id)) throw new Error(`Missing ${sheetName} record ${id}`);
    },
    getEmployeeId_: () => 'employee-1',
    normalizeModuleName_: (name) => name,
    ORDER_SHEETS: ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders'],
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {
      if (auditShouldFail) throw new Error('audit write failed');
    },
    safeSheetValue_: (value) => value,
  };
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  return { context, sheets, failAudit(value) { auditShouldFail = value; } };
}

function movement(overrides = {}) {
  return {
    itemType: 'PRODUCT',
    itemId: 'product-1',
    location: 'FINISHED',
    transactionType: 'ADJUSTMENT_IN',
    quantity: 3,
    idempotencyKey: 'key-1',
    ...overrides,
  };
}

test('posts one ledger movement and rejects duplicate idempotency keys', () => {
  const { context, sheets } = makeOperationsHarness();
  const result = context.postInventoryMovement(movement());
  assert.equal(result.balance, 3);
  assert.equal(sheets.Inventory.rows.length, 2);
  assert.equal(sheets.Inventory_Transactions.rows.length, 2);
  const saved = Object.fromEntries(sheets.Inventory_Transactions.headers.map((header, index) => [header, sheets.Inventory_Transactions.rows[1][index]]));
  assert.equal(saved.Quantity_Delta, 3);
  assert.equal(saved.Balance_After, 3);
  assert.throws(() => context.postInventoryMovement(movement()), /idempotency key has already been used/);
  assert.equal(sheets.Inventory_Transactions.rows.length, 2);
});

test('rejects a stock deduction larger than the current balance', () => {
  const { context, sheets } = makeOperationsHarness();
  context.postInventoryMovement(movement());
  assert.throws(() => context.postInventoryMovement(movement({
    transactionType: 'ADJUSTMENT_OUT',
    quantity: 4,
    idempotencyKey: 'key-2',
  })), /Insufficient stock/);
  assert.equal(sheets.Inventory.rows[1][sheets.Inventory.headers.indexOf('Quantity')], 3);
  assert.equal(sheets.Inventory_Transactions.rows.length, 2);
});

test('rolls back both balance and ledger if audit logging fails', () => {
  const { context, sheets, failAudit } = makeOperationsHarness();
  failAudit(true);
  assert.throws(() => context.postInventoryMovement(movement()), /audit write failed/);
  assert.equal(sheets.Inventory.rows.length, 1);
  assert.equal(sheets.Inventory_Transactions.rows.length, 1);
});

test('releases only the inspected QC-passed quantity and prevents a second release', () => {
  const { context, sheets } = makeOperationsHarness();
  const first = context.releaseQcStock('qc-1', 'RAW_PRODUCTION', 'qc-release-1');
  assert.equal(first.balance, 5);
  assert.throws(
    () => context.releaseQcStock('qc-1', 'RAW_PRODUCTION', 'qc-release-2'),
    /already been released/,
  );
  assert.equal(sheets.Inventory.rows[1][sheets.Inventory.headers.indexOf('Quantity')], 5);
  assert.equal(sheets.Inventory_Transactions.rows.length, 2);
});

test('reserves available stock once and dispatches only from that reservation', () => {
  const { context, sheets } = makeOperationsHarness();
  context.postInventoryMovement(movement({ quantity: 10 }));
  context.postInventoryMovement(movement({
    transactionType: 'SALE_RESERVATION',
    quantity: 4,
    sourceModule: 'Sales_Orders',
    sourceId: 'sales-1',
    idempotencyKey: 'reserve-1',
  }));
  let balanceRow = sheets.Inventory.rows[1];
  assert.equal(balanceRow[sheets.Inventory.headers.indexOf('Quantity')], 6);
  assert.equal(balanceRow[sheets.Inventory.headers.indexOf('Reserved_Quantity')], 4);

  context.postInventoryMovement(movement({
    transactionType: 'DISPATCH',
    quantity: 3,
    sourceModule: 'Sales_Orders',
    sourceId: 'sales-1',
    idempotencyKey: 'dispatch-1',
  }));
  balanceRow = sheets.Inventory.rows[1];
  assert.equal(balanceRow[sheets.Inventory.headers.indexOf('Quantity')], 6);
  assert.equal(balanceRow[sheets.Inventory.headers.indexOf('Reserved_Quantity')], 1);
  assert.throws(() => context.postInventoryMovement(movement({
    transactionType: 'DISPATCH',
    quantity: 2,
    sourceModule: 'Sales_Orders',
    sourceId: 'sales-1',
    idempotencyKey: 'dispatch-2',
  })), /exceeds the stock reserved/);
  assert.equal(sheets.Inventory_Transactions.rows.length, 4);
});

test('requires transfer-out before transfer-in and prevents moving more than the transfer record', () => {
  const { context, sheets } = makeOperationsHarness();
  context.postInventoryMovement(movement({ quantity: 5 }));
  const transferIn = movement({
    transactionType: 'TRANSFER_IN',
    quantity: 2,
    location: 'WAREHOUSE_B',
    sourceModule: 'Stock_Transfers',
    sourceId: 'transfer-1',
    idempotencyKey: 'transfer-in-early',
  });
  assert.throws(() => context.postInventoryMovement(transferIn), /cannot exceed the quantity moved out/);
  context.postInventoryMovement({
    ...transferIn,
    transactionType: 'TRANSFER_OUT',
    location: 'FINISHED',
    idempotencyKey: 'transfer-out',
  });
  assert.throws(() => context.postInventoryMovement({
    ...transferIn,
    transactionType: 'TRANSFER_OUT',
    location: 'FINISHED',
    idempotencyKey: 'transfer-out-duplicate',
  }), /exceeds the stock transfer quantity/);
  context.postInventoryMovement(transferIn);
  const balances = sheets.Inventory.rows.slice(1).map((row) => ({
    location: row[sheets.Inventory.headers.indexOf('Location')],
    quantity: row[sheets.Inventory.headers.indexOf('Quantity')],
  }));
  assert.deepEqual(balances, [
    { location: 'FINISHED', quantity: 3 },
    { location: 'WAREHOUSE_B', quantity: 2 },
  ]);
});
