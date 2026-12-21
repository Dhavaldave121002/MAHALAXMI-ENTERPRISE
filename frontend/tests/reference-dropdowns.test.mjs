import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function readRepo(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

function loadOpsSandbox(overrides = {}) {
  const opsSource = readRepo('Operations.gs');
  const configSource = readRepo('Config.gs');
  const cacheStore = new Map();
  const context = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    isFinite,
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cacheStore.has(k) ? cacheStore.get(k) : null),
        put: (k, v) => { cacheStore.set(k, v); },
      }),
    },
    getDataRevision_: (sheet) => `rev-${sheet}`,
    getAccountingDateKey_: (v) => (v ? String(v).slice(0, 10) : ''),
    getIdentity_: () => 'staff@example.com',
    getRoleProfile_: () => ({ role: 'ADMIN', email: 'staff@example.com' }),
    getPermissionSnapshot_: () => ({
      read: ['Purchase_Orders', 'Dispatch', 'Stock_Transfers', 'Production_Bundles', 'Employees', 'Machines', 'Suppliers', 'D2C_Orders', 'Sales_Orders', 'Products', 'Raw_Materials'],
      create: ['Purchase_Orders', 'Dispatch', 'Stock_Transfers', 'Production_Bundles'],
      update: [],
    }),
    getHeaderMap_: (sheet) => sheet.__headers,
    readSheetRowsMemo_: (sheet) => sheet.__rows,
    getSpreadsheet_: () => ({
      getSheetByName: (name) => overrides.sheets?.[name] || null,
    }),
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(configSource, context);
  vm.runInContext(opsSource, context);
  return { context, cacheStore };
}

test('getModuleReferenceOptions is registered across backend, proxy, vite dev, and client API', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    assert.match(readRepo(file), /getModuleReferenceOptions/, `${file} must expose getModuleReferenceOptions`);
  }
});

test('getModuleReferenceOptions returns labeled non-PII options, dependent maps, and caches per revision', () => {
  const makeSheet = (headers, rows) => ({
    __headers: headers,
    __rows: rows,
    getLastRow: () => rows.length + 1,
    getLastColumn: () => Object.keys(headers).length,
    getRange: () => ({ getValues: () => rows }),
  });
  const sheets = {
    Suppliers: makeSheet(
      { ID: 1, Supplier_Code: 2, Supplier_Name: 3, Status: 4, Phone: 5, Email: 6 },
      [
        ['SUP-1', 'S001', 'Apex Fabrics', 'ACTIVE', '9999999999', 'secret@apex.test'],
        ['SUP-2', 'S002', 'Old Mill', 'INACTIVE', '8888888888', 'old@mill.test'],
      ],
    ),
    D2C_Orders: makeSheet(
      { ID: 1, Order_Number: 2, Order_Date: 3, Status: 4 },
      [['ORD-1', 'D2C-1001', '2026-12-20', 'PENDING']],
    ),
    Production_Bundles: makeSheet(
      { ID: 1, Bundle_Code: 2, Lot_Number: 3, Status: 4 },
      [['BND-ID-1', 'BND-001', 'LOT-9', 'OPEN']],
    ),
    Products: makeSheet(
      { ID: 1, SKU: 2, Product_Name: 3, Status: 4 },
      [['PRD-1', 'MLX-101', 'Cotton Kurti', 'ACTIVE']],
    ),
    Raw_Materials: makeSheet(
      { ID: 1, Material_Code: 2, Material_Name: 3, Status: 4 },
      [['RM-1', 'FAB-01', 'Rayon Roll', 'ACTIVE']],
    ),
  };
  const { context, cacheStore } = loadOpsSandbox({ sheets });

  const poOpts = context.getModuleReferenceOptions('Purchase_Orders');
  assert.equal(poOpts.fields.Supplier_ID.length, 2);
  assert.equal(poOpts.fields.Supplier_ID[0].label, 'Apex Fabrics');
  assert.equal(poOpts.fields.Supplier_ID[0].secondary, 'S001');
  assert.equal(JSON.stringify(poOpts).includes('9999999999'), false);
  assert.equal(JSON.stringify(poOpts).includes('secret@apex.test'), false);
  assert.equal(cacheStore.has('erp-ref:Suppliers:rev-Suppliers'), true);

  const dispatchOpts = context.getModuleReferenceOptions('Dispatch');
  assert.equal(dispatchOpts.fields.Bundle_ID[0].label, 'BND-001');
  assert.equal(dispatchOpts.ordersByModule.D2C_Orders[0].label, 'D2C-1001');

  const transferOpts = context.getModuleReferenceOptions('Stock_Transfers');
  assert.equal(transferOpts.itemsByType.PRODUCT[0].label, 'Cotton Kurti');
  assert.equal(transferOpts.itemsByType.RAW_MATERIAL[0].label, 'Rayon Roll');
});

test('getModuleReferenceOptions blocks unauthorized modules and hides Roles for non-admins', () => {
  const sheets = {
    Roles: {
      __headers: { ID: 1, Role_Name: 2, Status: 3 },
      __rows: [['ROLE-1', 'ADMIN', 'ACTIVE']],
      getLastRow: () => 2,
    },
  };
  const { context } = loadOpsSandbox({
    sheets,
    getRoleProfile_: () => ({ role: 'OPERATOR', email: 'op@example.com' }),
    getPermissionSnapshot_: () => ({ read: ['Users'], create: [], update: [] }),
  });

  assert.throws(() => context.getModuleReferenceOptions('Purchase_Orders'), /permission/i);
  const usersOpts = context.getModuleReferenceOptions('Users');
  assert.equal(usersOpts.fields.Role_ID, undefined);
});

test('getProductionProductOptions allows newly added textile/garment modules', () => {
  const opsSource = readRepo('Operations.gs');
  for (const mod of ['Product_Variants', 'Production_Bundles', 'Production_Batches', 'Production_Plans', 'Piece_Rates', 'QC_Inspections']) {
    assert.match(opsSource, new RegExp(`'${mod}'`), `getProductionProductOptions allowlist should include ${mod}`);
  }
});

test('ModuleScreen renders dropdowns for reference IDs and invalidates module-ref-options on save', () => {
  const src = readRepo('frontend/src/ModuleScreen.tsx');
  assert.match(src, /const REFERENCE_ID_FIELDS = new Set/);
  assert.match(src, /function ReferenceSelect\(/);
  assert.match(src, /getModuleReferenceOptions/);
  assert.match(src, /queryClient\.invalidateQueries\(\{ queryKey: \['module-ref-options'\] \}\)/);
});
