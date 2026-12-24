import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const securitySource = await readFile(new URL('../../Security.gs', import.meta.url), 'utf8');

function snapshotFor(rolePolicy, role = 'SUPERVISOR') {
  const context = {
    DATA_SCHEMAS: {
      Products: [], Product_Listings: [], Production_Plans: [], Production_Batches: [], Production_Entries: [], Cutting_Entries: [],
      Machines: [], QC_Inspections: [], QC_Rejections: [], Inventory: [], Inventory_Transactions: [], Stock_Transfers: [],
      Raw_Materials: [], Suppliers: [], Purchase_Orders: [], GRN: [], Audit_Logs: [], File_Metadata: [],
      D2C_Orders: [], Marketplace_Orders: [], B2B_Orders: [], Sales_Order_Items: [], Sales_Targets: [],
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
  return context.getPermissionSnapshot_({ role, roleId: '' });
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

test('Back Office defaults expose only production, inventory, and purchase workflow modules', () => {
  const permissions = snapshotFor({}, 'BACK_OFFICE');
  const expectedModules = [
    'Production_Plans', 'Production_Batches', 'Production_Entries', 'Cutting_Entries',
    'Machines', 'QC_Inspections', 'QC_Rejections', 'Inventory', 'Inventory_Transactions',
    'Stock_Transfers', 'Raw_Materials', 'Suppliers', 'Purchase_Orders', 'GRN',
  ];
  assert.deepEqual(Array.from(permissions.read).sort(), expectedModules.slice().sort());
  assert.equal(permissions.write.includes('Inventory'), false);
  assert.equal(permissions.create.includes('Inventory_Transactions'), true);
  assert.equal(permissions.update.includes('Inventory_Transactions'), false);
  assert.deepEqual(Array.from(permissions.approve), []);
  assert.deepEqual(Array.from(permissions.upload), []);
});

test('Back Office permissions cannot be expanded beyond its three departments', () => {
  const permissions = snapshotFor({
    BACK_OFFICE: {
      read: ['*'],
      write: ['*'],
      approve: ['*'],
      upload: ['*'],
    },
  }, 'BACK_OFFICE');
  const allowedModules = [
    'Production_Plans', 'Production_Batches', 'Production_Entries', 'Cutting_Entries',
    'Machines', 'QC_Inspections', 'QC_Rejections', 'Inventory', 'Inventory_Transactions',
    'Stock_Transfers', 'Raw_Materials', 'Suppliers', 'Purchase_Orders', 'GRN',
  ];
  const writableModules = allowedModules.filter((moduleName) => moduleName !== 'Machines' && moduleName !== 'Inventory');
  const updatableModules = writableModules.filter((moduleName) => moduleName !== 'Inventory_Transactions');
  assert.deepEqual(Array.from(permissions.read).sort(), allowedModules.slice().sort());
  for (const operation of ['create', 'write']) {
    assert.deepEqual(Array.from(permissions[operation]).sort(), writableModules.slice().sort());
  }
  assert.deepEqual(Array.from(permissions.update).sort(), updatableModules.slice().sort());
  for (const operation of ['approve', 'upload']) {
    assert.deepEqual(Array.from(permissions[operation]).sort(), allowedModules.slice().sort());
  }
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

test('e-commerce executives can manage D2C, marketplace, and order item records', () => {
  const permissions = snapshotFor({}, 'ECOMMERCE_EXECUTIVE');
  for (const operation of ['read', 'create', 'update', 'write']) {
    assert.deepEqual(Array.from(permissions[operation]).sort(), ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items']);
  }
  assert.deepEqual(Array.from(permissions.approve), []);
  assert.deepEqual(Array.from(permissions.upload), []);
  const hyphenatedRole = snapshotFor({}, 'E_COMMERCE_EXECUTIVE');
  assert.deepEqual(Array.from(hyphenatedRole.write).sort(), ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items']);
});

test('explicit e-commerce permissions cannot grant unrelated modules or sales targets', () => {
  const permissions = snapshotFor({
    ECOMMERCE_EXECUTIVE: {
      read: ['*'],
      write: ['*'],
      approve: ['*'],
      upload: ['*'],
    },
  }, 'ECOMMERCE_EXECUTIVE');
  assert.deepEqual(Array.from(permissions.read).sort(), ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items']);
  assert.deepEqual(Array.from(permissions.write).sort(), ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items']);
  assert.deepEqual(Array.from(permissions.approve), []);
  assert.deepEqual(Array.from(permissions.upload), []);
});

test('sales targets remain admin-only even when a sales role has explicit grants', () => {
  const permissions = snapshotFor({
    SALES: { read: ['Sales_Targets', 'B2B_Orders', 'D2C_Orders'], write: ['Sales_Targets'] },
  }, 'SALES');
  assert.deepEqual(Array.from(permissions.read), ['B2B_Orders']);
  assert.deepEqual(Array.from(permissions.write), []);
});

test('sales and e-commerce roles can read dashboard product cards without product module access', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });
  const noProductModuleAccess = { read: [] };
  assert.equal(context.canReadProductCatalogCards_({ role: 'SALES_EXECUTIVE' }, noProductModuleAccess), true);
  assert.equal(context.canReadProductCatalogCards_({ role: 'E_COMMERCE_EXECUTIVE' }, noProductModuleAccess), true);
  assert.equal(context.canReadProductCatalogCards_({ role: 'SUPERVISOR' }, noProductModuleAccess), false);
  assert.equal(context.canReadProductCatalogCards_({ role: 'EMPLOYEE' }, { read: ['Products'] }), true);
});

test('product image previews only follow catalog and product-picker permissions', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });
  assert.equal(context.canReadProductImagePreviews_({ role: 'SALES_EXECUTIVE' }, { read: [], create: [] }), true);
  assert.equal(context.canReadProductImagePreviews_({ role: 'BACK_OFFICE' }, { read: ['Production_Entries'], create: [] }), true);
  assert.equal(context.canReadProductImagePreviews_({ role: 'EMPLOYEE' }, { read: [], create: ['Inventory_Transactions'] }), true);
  assert.equal(context.canReadProductImagePreviews_({ role: 'SUPERVISOR' }, { read: [], create: [] }), false);
});

test('supervisors get label-only product listing access without Product_Listings module access', () => {
  const context = {};
  vm.createContext(context);
  vm.runInContext(securitySource, context, { filename: 'Security.gs' });
  assert.equal(context.canReadProductLabelDownloads_({ role: 'SUPERVISOR' }, { read: [] }), true);
  assert.equal(context.canReadProductLabelDownloads_({ role: 'SALES_EXECUTIVE' }, { read: [] }), false);
  assert.equal(context.canReadProductLabelDownloads_({ role: 'EMPLOYEE' }, { read: ['Product_Listings'] }), true);

  const supervisorPermissions = snapshotFor({}, 'SUPERVISOR');
  assert.equal(supervisorPermissions.read.includes('Product_Listings'), false);
});
