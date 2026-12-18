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

test('database setup adds one active Back Office role and keeps reruns idempotent', () => {
  const headers = ['ID', 'Created_At', 'Updated_At', 'Employee_ID', 'Role_Name', 'Description', 'Status'];
  const values = [headers];
  const roleSheet = {
    getLastRow: () => values.length,
    getLastColumn: () => headers.length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map((valueRow) => valueRow.slice(column - 1, column - 1 + columnCount)),
    }),
    appendRow: (row) => values.push(row),
  };
  const context = {
    Utilities: { getUuid: () => 'back-office-role-id' },
    getHeaderMap_: () => Object.fromEntries(headers.map((header, index) => [header, index + 1])),
  };
  vm.createContext(context);
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  const spreadsheet = { getSheetByName: (name) => name === 'Roles' ? roleSheet : null };

  context.ensureBackOfficeRole_(spreadsheet);
  context.ensureBackOfficeRole_(spreadsheet);

  assert.equal(values.length, 2);
  assert.equal(values[1][0], 'back-office-role-id');
  assert.equal(values[1][4], 'Back Office');
  assert.equal(values[1][5], 'Production & QC, Inventory & Warehouse, and Purchase & Suppliers');
  assert.equal(values[1][6], 'ACTIVE');
});

test('production entries reject invalid time ranges, dates, and non-positive quantities', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });

  const validEntry = {
    Entry_Date: '2026-12-07',
    Start_Time: '09:30',
    End_Time: '12:30',
    Quantity: 80,
  };
  assert.doesNotThrow(() => context.validateProductionEntryRecord_(validEntry));
  assert.throws(() => context.validateProductionEntryRecord_({ ...validEntry, End_Time: '09:00' }), /End_Time must be later/);
  assert.throws(() => context.validateProductionEntryRecord_({ ...validEntry, Entry_Date: '2026-02-30' }), /Entry_Date must be a valid calendar date/);
  assert.throws(() => context.validateProductionEntryRecord_({ ...validEntry, Quantity: 0 }), /Quantity must be greater than zero/);
});

test('protected ledger and audit modules reject direct record deletion', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  context.normalizeModuleName_ = (name) => name;
  for (const sheetName of ['Users', 'Inventory', 'Inventory_Transactions', 'Audit_Logs', 'Approvals']) {
    assert.throws(() => context.deleteRecord({ sheetName, recordId: 'test-id' }), /cannot be deleted directly|append-only/);
  }
});

test('cutting entries accept positive quantity units and reject invalid values', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });

  const validEntry = {
    Entry_Date: '2026-12-18',
    Quantity: 25,
    Unit: 'pcs',
  };
  assert.doesNotThrow(() => context.validateCuttingEntryRecord_(validEntry));
  assert.throws(() => context.validateCuttingEntryRecord_({ ...validEntry, Quantity: 0 }), /Quantity must be greater than zero/);
  assert.throws(() => context.validateCuttingEntryRecord_({ ...validEntry, Unit: 'box' }), /Unit must be one of/);
  assert.throws(() => context.validateCuttingEntryRecord_({ ...validEntry, Entry_Date: '2026-02-30' }), /Entry_Date must be a valid calendar date/);
});

test('new products get an ERP SKU automatically when no SKU is provided', () => {
  const { context, rows } = createProductSaveContext();
  const result = context.saveRecord({
    sheetName: 'Products',
    record: { Product_Name: 'Sample product', Cost_Price: 100 },
  });

  assert.equal(result.record.SKU, 'MLX-12345678ABCDEFAB');
  assert.equal(rows[0][4], result.record.SKU);
});

test('new catalog products can be saved without cost until a sales item is recorded', () => {
  const { context, rows } = createProductSaveContext();
  const result = context.saveRecord({
    sheetName: 'Products',
    record: { Product_Name: 'Insulated Roti Cover' },
  });

  assert.equal(result.record.Product_Name, 'Insulated Roti Cover');
  assert.equal(result.record.SKU, 'MLX-12345678ABCDEFAB');
  assert.equal(result.record.Cost_Price, '');
  assert.equal(rows[0][8], '');
});

test('a provided product cost must still be greater than zero', () => {
  const { context } = createProductSaveContext();
  assert.throws(() => context.saveRecord({
    sheetName: 'Products',
    record: { Product_Name: 'Insulated Roti Cover', Cost_Price: 0 },
  }), /Cost_Price must be greater than zero when provided/);
});

test('product listing title adds its missing sheet column before saving', () => {
  const headers = [
    'ID', 'Created_At', 'Updated_At', 'Employee_ID', 'Product_ID', 'Platform',
    'Platform_SKU', 'Listing_URL', 'Listing_Status', 'List_Price', 'Idempotency_Key',
  ];
  const rows = [
    headers,
    ['existing-listing', '', '', 'employee-id', 'product-old', 'Amazon', 'old-sku', '', '', '', 'old-key'],
  ];
  const sheet = {
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getRange: (row, column, rowCount, columnCount) => ({
      getValues: () => Array.from({ length: rowCount }, (_, rowOffset) =>
        Array.from({ length: columnCount }, (_, columnOffset) => rows[row - 1 + rowOffset]?.[column - 1 + columnOffset] ?? ''),
      ),
      setValues: (values) => values.forEach((valuesRow, rowOffset) => valuesRow.forEach((value, columnOffset) => {
        rows[row - 1 + rowOffset][column - 1 + columnOffset] = value;
      })),
    }),
    appendRow: (values) => rows.push(values),
  };
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  Object.assign(context, {
    normalizeModuleName_: (name) => name,
    normalizeCellValue_: (value) => value,
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: (target) => Object.fromEntries(rows[0].map((header, index) => [header, index + 1])),
    findRowById_: () => 0,
    validateUniqueFields_: () => {},
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'employee-id',
    getRowObject_: () => ({}),
    serializeRecord_: (record) => record,
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    },
    Utilities: { getUuid: () => 'new-listing-id' },
  });

  const result = context.saveRecord({
    sheetName: 'Product_Listings',
    record: {
      Product_ID: 'product-new',
      Platform: 'Amazon',
      Listing_Title: 'Wrapzy Insulated Roti Cover with Zip Pack of 2',
      Platform_SKU: 'Wrapzy-Insulated-P2',
      Idempotency_Key: 'new-key',
    },
  });

  assert.ok(rows[0].includes('Listing_Title'));
  assert.equal(rows[1][6], 'old-sku');
  assert.equal(result.record.Listing_Title, 'Wrapzy Insulated Roti Cover with Zip Pack of 2');
});

test('sales order item cost is copied from the product and cannot be supplied by the client', () => {
  const productHeaders = ['ID', 'SKU', 'Product_Name', 'Cost_Price'];
  const orderHeaders = ['ID', 'Order_Number', 'Order_Date', 'Status'];
  const itemHeaders = ['ID', 'Order_Module', 'Order_ID', 'Product_ID', 'Quantity', 'Unit_Sale_Price', 'Unit_Cost_Price', 'Discount_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee', 'Refund_Amount'];
  const rowsByName = {
    Products: { headers: productHeaders, rows: [['product-id', 'MLX-1', 'Sample shirt', 40]] },
    D2C_Orders: { headers: orderHeaders, rows: [['order-id', 'D2C-1', '2026-03-01', 'DELIVERED']] },
    Sales_Order_Items: { headers: itemHeaders, rows: [] },
  };
  const headerMap = (sheet) => Object.fromEntries(sheet.headers.map((header, index) => [header, index + 1]));
  const sheetFor = (name) => {
    const data = rowsByName[name];
    return {
      name,
      getLastRow: () => data.rows.length + 1,
      getLastColumn: () => data.headers.length,
      getRange: (row, column, rowCount, columnCount) => ({
        getValues: () => data.rows.slice(row - 1, row - 1 + rowCount)
          .map((values) => values.slice(column - 1, column - 1 + columnCount)),
      }),
    };
  };
  const context = {
    getDataSheet_: sheetFor,
    getHeaderMap_: (sheet) => headerMap(rowsByName[sheet.name]),
    findRowById_: (sheet, id) => {
      const data = Object.values(rowsByName).find((item) => item.rows.some((row) => String(row[0]) === String(id)));
      return data ? data.rows.findIndex((row) => String(row[0]) === String(id)) + 2 : 0;
    },
    getCurrentRecordValue_: (sheet, row, column) => {
      const data = rowsByName[sheet.name];
      return data?.rows[row - 2]?.[column - 1];
    },
    getRowObject_: () => ({}),
    requireModuleAccess_: () => {},
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  Object.assign(context, {
    getDataSheet_: sheetFor,
    getHeaderMap_: (sheet) => headerMap(rowsByName[sheet.name]),
    findRowById_: (sheet, id) => {
      const data = Object.values(rowsByName).find((item) => item.rows.some((row) => String(row[0]) === String(id)));
      return data ? data.rows.findIndex((row) => String(row[0]) === String(id)) + 2 : 0;
    },
    getCurrentRecordValue_: (sheet, row, column) => {
      const data = rowsByName[sheet.name];
      return data?.rows[row - 2]?.[column - 1];
    },
    getRowObject_: () => ({}),
    requireModuleAccess_: () => {},
  });
  const sheet = sheetFor('Sales_Order_Items');
  const record = {
    Order_Module: 'D2C_Orders',
    Order_ID: 'order-id',
    Product_ID: 'product-id',
    Quantity: 2,
    Unit_Sale_Price: 100,
    Discount_Amount: 0,
    Tax_Amount: 0,
    Platform_Fee: 0,
    Courier_Fee: 0,
    Refund_Amount: 0,
  };

  context.prepareSalesOrderItemRecord_(record, 0, sheet, headerMap(rowsByName.Sales_Order_Items));
  assert.equal(record.Unit_Cost_Price, 40);
  assert.equal(record.Discount_Amount, 0);
  assert.equal(record.Refund_Amount, 0);

  rowsByName.Products.rows[0][3] = '';
  assert.throws(() => context.prepareSalesOrderItemRecord_({
    ...record,
    Unit_Cost_Price: undefined,
  }, 0, sheet, headerMap(rowsByName.Sales_Order_Items)), /Add a positive Cost_Price to the product/);

  const maliciousContext = {
    normalizeModuleName_: (name) => name,
    requireModuleAccess_: () => {},
    getDataSheet_: () => sheet,
    getHeaderMap_: () => headerMap(rowsByName.Sales_Order_Items),
    findRowById_: () => 0,
    Utilities: { getUuid: () => 'new-item-id' },
  };
  vm.createContext(maliciousContext);
  vm.runInContext(databaseSource, maliciousContext, { filename: 'Database.gs' });
  Object.assign(maliciousContext, {
    getDataSheet_: () => sheet,
    getHeaderMap_: () => headerMap(rowsByName.Sales_Order_Items),
    findRowById_: () => 0,
  });
  assert.throws(() => maliciousContext.saveRecord({
    sheetName: 'Sales_Order_Items',
    record: { Unit_Cost_Price: 1 },
  }), /Unit_Cost_Price is managed by the server/);
});
