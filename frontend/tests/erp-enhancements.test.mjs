import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import erpHandler from '../api/erp.js';

const configSource = await readFile(new URL('../../Config.gs', import.meta.url), 'utf8');
const databaseSource = await readFile(new URL('../../Database.gs', import.meta.url), 'utf8');
const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');
const moduleScreenSource = await readFile(new URL('../src/ModuleScreen.tsx', import.meta.url), 'utf8');

function makeSheet(headers, rows = []) {
  const values = [headers, ...rows];
  return {
    headers,
    rows: values,
    headerMap: Object.fromEntries(headers.map((header, index) => [header, index + 1])),
    getLastRow: () => values.length,
    getLastColumn: () => headers.length,
    getName: () => 'MockSheet',
    getRange: (row, column, rowCount = 1, columnCount = 1) => ({
      getValues: () => values.slice(row - 1, row - 1 + rowCount)
        .map((valueRow) => valueRow.slice(column - 1, column - 1 + columnCount)),
      getValue: () => values[row - 1]?.[column - 1],
      setValues: (next) => {
        next.forEach((nextRow, idx) => {
          values[row - 1 + idx] = nextRow.slice();
        });
      },
      createTextFinder: (needle) => {
        let exact = false;
        let matchCase = false;
        const finder = {
          matchEntireCell: () => { exact = true; return finder; },
          matchCase: (flag = true) => { matchCase = Boolean(flag); return finder; },
          findNext: () => finder.findAll()[0] || null,
          findAll: () => {
            const found = [];
            const target = matchCase ? String(needle) : String(needle).toLowerCase();
            for (let i = row - 1; i < values.length; i += 1) {
              const cellRaw = String(values[i][column - 1] ?? '');
              const cell = matchCase ? cellRaw : cellRaw.toLowerCase();
              if (exact ? cell === target : cell.includes(target)) {
                found.push({ getRow: () => i + 1 });
              }
            }
            return found;
          },
        };
        return finder;
      },
    }),
    appendRow: (row) => values.push(row.slice()),
    deleteRow: (row) => values.splice(row - 1, 1),
  };
}

function makeOperationsContext(sheets, { role = 'ADMIN', permissions } = {}) {
  const spreadsheet = { getSheetByName: (name) => sheets[name] || null };
  const allRead = Object.keys(sheets);
  const context = {
    getIdentity_: () => 'admin@example.com',
    getRoleProfile_: () => ({ role, roleId: '' }),
    getPermissionSnapshot_: () => permissions || { read: allRead },
    requireModuleAccess_: (moduleName, op) => {
      const allowed = (permissions ? permissions[op] : allRead) || allRead;
      if (!allowed.includes(moduleName)) throw new Error(`Forbidden: ${moduleName}`);
      return { email: 'admin@example.com', role };
    },
    getSpreadsheet_: () => spreadsheet,
    getDataSheet_: (name) => {
      if (!sheets[name]) throw new Error(`Missing tab ${name}`);
      return sheets[name];
    },
    getHeaderMap_: (sheet) => sheet.headerMap,
    getRowObject_: (sheet, row, headers) => Object.fromEntries(
      Object.keys(headers).map((name) => [name, sheet.rows[row - 1][headers[name] - 1]]),
    ),
    serializeRecord_: (rec) => Object.fromEntries(
      Object.entries(rec).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]),
    ),
    validateCalendarDate_: (val) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(val))) throw new Error('Invalid date');
    },
    Utilities: { formatDate: (date) => date.toISOString().slice(0, 10) },
    Session: { getScriptTimeZone: () => 'UTC' },
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  return context;
}

test('bundle validation rejects completed + rejected exceeding bundle quantity', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  assert.doesNotThrow(() => context.validateProductionBundleRecord_({ Quantity: 50, Completed_Qty: 30, Rejected_Qty: 20 }));
  assert.throws(() => context.validateProductionBundleRecord_({ Quantity: 50, Completed_Qty: 40, Rejected_Qty: 15 }), /cannot exceed/);
  assert.throws(() => context.validateProductionBundleRecord_({ Quantity: 0 }), /greater than zero/);
});

test('machine maintenance, piece rate, and purchase return validators enforce integrity', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  assert.doesNotThrow(() => context.validateMachineMaintenanceRecord_({ Issue_Date: '2026-04-01', Downtime_Minutes: 30, Cost_Amount: 250 }));
  assert.throws(() => context.validateMachineMaintenanceRecord_({ Issue_Date: '2026-04-01', Downtime_Minutes: -5 }), /cannot be negative/);
  assert.doesNotThrow(() => context.validatePieceRateRecord_({ Rate_Per_Piece: 12.5, Effective_From: '2026-04-01' }));
  assert.throws(() => context.validatePieceRateRecord_({ Rate_Per_Piece: -1 }), /zero or greater/);
  assert.doesNotThrow(() => context.validatePurchaseReturnRecord_({ Quantity: 5, Return_Date: '2026-04-02', Amount: 500 }));
  assert.throws(() => context.validatePurchaseReturnRecord_({ Quantity: 0, Return_Date: '2026-04-02' }), /greater than zero/);
});

test('optimistic concurrency check rejects stale updates in saveRecord', () => {
  const headers = ['ID', 'Created_At', 'Updated_At', 'Employee_ID', 'Supplier_Name'];
  const sheet = makeSheet(headers, [['sup-1', '2026-01-01T00:00:00.000Z', '2026-02-01T12:00:00.000Z', 'emp-1', 'Old Name']]);
  const context = {
    normalizeModuleName_: (name) => name,
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => sheet.headerMap,
    findRowById_: () => 2,
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'emp-1',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { getUuid: () => 'uuid-1' },
  };
  vm.createContext(context);
  vm.runInContext(configSource, context, { filename: 'Config.gs' });
  vm.runInContext(databaseSource, context, { filename: 'Database.gs' });
  Object.assign(context, {
    requireModuleAccess_: () => ({ email: 'admin@example.com' }),
    getDataSheet_: () => sheet,
    getHeaderMap_: () => sheet.headerMap,
    findRowById_: () => 2,
    validateRelatedIds_: () => {},
    getEmployeeId_: () => 'emp-1',
    bumpDataRevision_: () => {},
    appendAuditLog_: () => {},
  });
  assert.throws(() => context.saveRecord({
    sheetName: 'Suppliers',
    record: { ID: 'sup-1', Supplier_Name: 'New Name' },
    expectedUpdatedAt: '2026-01-15T00:00:00.000Z',
  }), /updated by someone else/);
});

test('getBusinessAlerts computes low-stock, pending counts, machine alerts, and stock valuation', () => {
  const sheets = {
    Inventory: makeSheet(['ID', 'Item_Type', 'Item_ID', 'Quantity'], [
      ['inv-1', 'RAW_MATERIAL', 'rm-1', 8],
      ['inv-2', 'RAW_MATERIAL', 'rm-2', 50],
      ['inv-3', 'PRODUCT', 'p-1', 10],
    ]),
    Raw_Materials: makeSheet(['ID', 'Material_Code', 'Material_Name', 'Unit', 'Reorder_Level', 'Unit_Cost', 'Status'], [
      ['rm-1', 'FAB-01', 'Cotton Fabric', 'm', 10, 100, 'ACTIVE'],
      ['rm-2', 'THR-01', 'Thread', 'pcs', 20, 10, 'ACTIVE'],
    ]),
    Products: makeSheet(['ID', 'SKU', 'Product_Name', 'Cost_Price'], [
      ['p-1', 'MLX-1', 'Kurti', 200],
    ]),
    D2C_Orders: makeSheet(['ID', 'Status'], [['o-1', 'PENDING'], ['o-2', 'DELIVERED']]),
    Marketplace_Orders: makeSheet(['ID', 'Status'], [['o-3', 'NEW']]),
    B2B_Orders: makeSheet(['ID', 'Status'], []),
    Dispatch: makeSheet(['ID', 'Status', 'Pending_Qty'], [['d-1', 'PARTIAL', 5], ['d-2', 'DELIVERED', 0]]),
    Production_Batches: makeSheet(['ID', 'Status', 'Target_Qty', 'Actual_Qty'], [['b-1', 'OPEN', 100, 40]]),
    Production_Bundles: makeSheet(['ID', 'Status', 'Pending_Qty'], [['bn-1', 'IN_PROGRESS', 20]]),
    Machines: makeSheet(['ID', 'Machine_Code', 'Machine_Name', 'Status', 'Next_Maintenance_Date'], [
      ['m-1', 'M-01', 'Stitcher 1', 'BREAKDOWN', ''],
      ['m-2', 'M-02', 'Overlock 1', 'ACTIVE', '2026-01-01'],
    ]),
  };
  const context = makeOperationsContext(sheets);
  const alerts = JSON.parse(JSON.stringify(context.getBusinessAlerts()));
  assert.equal(alerts.lowStockCount, 1);
  assert.equal(alerts.lowStockItems[0].code, 'FAB-01');
  assert.equal(alerts.pendingOrdersCount, 2);
  assert.equal(alerts.pendingDispatchCount, 1);
  assert.equal(alerts.pendingProductionCount, 1);
  assert.equal(alerts.activeBundlesCount, 1);
  assert.equal(alerts.machineAlertsCount, 2);
  // 8*100 + 50*10 + 10*200 = 800 + 500 + 2000 = 3300
  assert.equal(alerts.estimatedStockValue, 3300);
});

test('getWorkerEarningsReport calculates piece-rate wages using effective dates', () => {
  const sheets = {
    Production_Entries: makeSheet(
      ['ID', 'Product_ID', 'Operator_Name', 'Operation', 'Quantity', 'Entry_Date', 'Piece_Rate_Applied', 'Earned_Amount'],
      [
        ['e-1', 'p-1', 'Kajal', 'Stitching', 20, '2026-04-10', '', ''],
        ['e-2', 'p-1', 'Kajal', 'Stitching', 10, '2026-04-12', '', ''],
        ['e-3', 'p-2', 'Meera', 'Packing', 50, '2026-04-12', '', ''],
      ],
    ),
    Products: makeSheet(['ID', 'SKU', 'Product_Name'], [['p-1', 'MLX-1', 'Shirt'], ['p-2', 'MLX-2', 'Cap']]),
    Piece_Rates: makeSheet(['ID', 'Product_ID', 'Operation', 'Rate_Per_Piece', 'Effective_From', 'Status'], [
      ['r-1', 'p-1', 'Stitching', 15, '2026-04-01', 'ACTIVE'],
      ['r-2', 'p-1', 'Stitching', 18, '2026-04-12', 'ACTIVE'],
    ]),
  };
  const context = makeOperationsContext(sheets);
  const report = JSON.parse(JSON.stringify(context.getWorkerEarningsReport('2026-04-01', '2026-04-30')));
  assert.equal(report.entryCount, 3);
  assert.equal(report.totalPieces, 80);
  // Kajal: 20*15 + 10*18 = 480
  assert.equal(report.totalEarned, 480);
  assert.equal(report.unratedEntries, 1);
  assert.equal(report.workers[0].operatorName, 'Kajal');
  assert.equal(report.workers[0].earned, 480);
});

test('getGstSummary computes output GST, input GST, net payable, and pending supplier payables', () => {
  const sheets = {
    D2C_Orders: makeSheet(['ID', 'Order_Date', 'Status'], [['o-1', '2026-04-05', 'DELIVERED']]),
    Marketplace_Orders: makeSheet(['ID', 'Order_Date', 'Status'], []),
    B2B_Orders: makeSheet(['ID', 'Order_Date', 'Status'], []),
    Sales_Order_Items: makeSheet(
      ['ID', 'Order_Module', 'Order_ID', 'Quantity', 'Unit_Sale_Price', 'Discount_Amount', 'Refund_Amount', 'Tax_Amount'],
      [['l-1', 'D2C_Orders', 'o-1', 2, 1000, 0, 0, 214.29]],
    ),
    Purchase_Orders: makeSheet(
      ['ID', 'Order_Date', 'Status', 'Total_Amount', 'Tax_Amount', 'Paid_Amount', 'Payment_Status'],
      [['po-1', '2026-04-02', 'OPEN', 1180, 180, 500, 'PARTIAL']],
    ),
  };
  const context = makeOperationsContext(sheets, { role: 'ADMIN' });
  const gst = JSON.parse(JSON.stringify(context.getGstSummary('2026-04')));
  assert.equal(gst.outputGst, 214.29);
  assert.equal(gst.inputGst, 180);
  assert.equal(gst.netGstPayable, 34.29);
  assert.equal(gst.pendingPayables, 680);

  const nonAdmin = makeOperationsContext(sheets, { role: 'SUPERVISOR' });
  assert.throws(() => nonAdmin.getGstSummary('2026-04'), /administrators only/);
});

test('lookupBundleByCode resolves bundle by code or QR payload and joins names', () => {
  const sheets = {
    Production_Bundles: makeSheet(
      ['ID', 'Bundle_Code', 'QR_Payload', 'Product_ID', 'Machine_ID', 'Worker_ID', 'Quantity', 'Pending_Qty'],
      [['bn-1', 'BND-ABC123', 'MLX-BUNDLE:BND-ABC123', 'p-1', 'm-1', 'emp-1', 40, 15]],
    ),
    Products: makeSheet(['ID', 'SKU', 'Product_Name'], [['p-1', 'MLX-1', 'Roti Cover']]),
    Machines: makeSheet(['ID', 'Machine_Code', 'Machine_Name'], [['m-1', 'M-01', 'Stitcher']]),
    Employees: makeSheet(['ID', 'Employee_Code', 'Employee_Name'], [['emp-1', 'E-01', 'Rina']]),
  };
  const context = makeOperationsContext(sheets);
  const found = JSON.parse(JSON.stringify(context.lookupBundleByCode('MLX-BUNDLE:BND-ABC123')));
  assert.equal(found.bundle.Bundle_Code, 'BND-ABC123');
  assert.equal(found.productName, 'Roti Cover');
  assert.equal(found.machineName, 'Stitcher');
  assert.equal(found.workerName, 'Rina');
});

test('summarizeProductionRows_ falls back to Operator_Name when Batch_ID is empty', () => {
  const context = makeOperationsContext({});
  const entryHeaders = { Batch_ID: 1, Operator_Name: 2, Quantity: 3 };
  const batchHeaders = { ID: 1, Operator_Employee_ID: 2, Target_Qty: 3, Passed_Qty: 4, Rejected_Qty: 5 };
  const entries = [['', 'Kajal', 25]];
  const rows = JSON.parse(JSON.stringify(context.summarizeProductionRows_('operator', entries, [], entryHeaders, batchHeaders, {})));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Kajal');
  assert.equal(rows[0].actual, 25);
});

test('ERP proxy sets Referrer-Policy and allows new analytics actions', async () => {
  process.env.GAS_API_URL = 'https://script.google.com/macros/s/deployment/exec';
  process.env.ERP_PROXY_TOKEN = 'server-only-proxy-secret-with-more-than-32-characters';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: true, data: {} });
  try {
    for (const action of ['getBusinessAlerts', 'getWorkerEarningsReport', 'getGstSummary', 'lookupBundleByCode']) {
      const headers = {};
      const res = {
        statusCode: 200,
        body: undefined,
        setHeader(k, v) { headers[k] = v; return this; },
        status(c) { this.statusCode = c; return this; },
        json(v) { this.body = v; return this; },
      };
      await erpHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { action, args: [] } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(headers['Referrer-Policy'], 'no-referrer');
    }
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.GAS_API_URL;
    delete process.env.ERP_PROXY_TOKEN;
  }
});

test('ModuleScreen fixes TransferEditor mutation wiring, numeric field detection, and CSV formula protection', () => {
  assert.match(moduleScreenSource, /showTransfer && <TransferEditor[\s\S]*?!transferMutation\.isPending[\s\S]*?transferMutation\.mutate\(payload\)/);
  assert.match(moduleScreenSource, /function isNumericField\(field: string\) \{[\s\S]*number[\s\S]*return false;/);
  assert.match(moduleScreenSource, /function csvEscape\(value: unknown\) \{[\s\S]*\[=\+\\-@\\t\\r\]/);
});
