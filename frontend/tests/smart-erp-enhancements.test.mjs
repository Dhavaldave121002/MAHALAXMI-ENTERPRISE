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

function loadSecuritySandbox() {
  const context = {
    console,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => null,
      }),
    },
    Session: { getActiveUser: () => ({ getEmail: () => '' }) },
  };
  vm.createContext(context);
  vm.runInContext(readRepo('Config.gs'), context);
  vm.runInContext(readRepo('Security.gs'), context);
  return context;
}

test('all 6 user role families enforce least-privilege security boundaries', () => {
  const security = loadSecuritySandbox();
  const forbiddenWritesForNonAdmins = ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Sales_Targets'];

  for (const role of ['WORKER', 'ACCOUNTANT', 'SALES', 'SALES_TEAM', 'STORE_MANAGER', 'INVENTORY_MANAGER']) {
    const perms = security.getPermissionSnapshot_({ role, roleId: '' });
    assert.ok(perms.read.length > 0, `${role} should have authorized read modules`);
    for (const forbidden of forbiddenWritesForNonAdmins) {
      assert.equal(perms.create.includes(forbidden), false, `${role} must not create ${forbidden}`);
      assert.equal(perms.update.includes(forbidden), false, `${role} must not update ${forbidden}`);
    }
    assert.equal(perms.update.includes('Inventory_Transactions'), false, `${role} must not mutate ledger history`);
  }
  const supervisor = security.getPermissionSnapshot_({ role: 'SUPERVISOR', roleId: '' });
  for (const forbidden of ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Sales_Targets']) {
    assert.equal(supervisor.create.includes(forbidden), false, `SUPERVISOR must not create ${forbidden}`);
    assert.equal(supervisor.update.includes(forbidden), false, `SUPERVISOR must not update ${forbidden}`);
  }

  const worker = security.getPermissionSnapshot_({ role: 'WORKER', roleId: '' });
  assert.ok(worker.read.includes('Production_Bundles'));
  assert.ok(worker.create.includes('Production_Entries'));
  assert.ok(worker.create.includes('Machine_Maintenance'));
  assert.equal(worker.read.includes('Finance'), false);

  const accountant = security.getPermissionSnapshot_({ role: 'ACCOUNTANT', roleId: '' });
  assert.ok(accountant.write.includes('Finance'));
  assert.ok(accountant.write.includes('Expenses'));
  assert.equal(accountant.write.includes('Production_Entries'), false);

  const sales = security.getPermissionSnapshot_({ role: 'SALES_TEAM', roleId: '' });
  assert.ok(sales.write.includes('Leads'));
  assert.ok(sales.write.includes('Quotations'));
  assert.equal(sales.read.includes('Audit_Logs'), false);

  const store = security.getPermissionSnapshot_({ role: 'STORE_MANAGER', roleId: '' });
  assert.ok(store.create.includes('Inventory_Transactions'));
  assert.ok(store.write.includes('GRN'));
  assert.ok(store.write.includes('Stock_Transfers'));
  assert.equal(store.write.includes('Finance'), false);

  // Role name variants (e.g. "Sales Executive", "Sales Manager", "Salesman", "Warehouse Manager", "Karigar")
  for (const salesVariant of ['SALES_EXECUTIVE', 'SALES_MANAGER', 'SALES_PERSON', 'SALES_REP', 'SALESMAN']) {
    const perms = security.getPermissionSnapshot_({ role: salesVariant, roleId: '' });
    assert.ok(perms.read.includes('Leads'), `${salesVariant} should get Leads access automatically`);
    assert.ok(perms.read.includes('B2B_Orders'), `${salesVariant} should get B2B_Orders access automatically`);
    assert.ok(perms.read.includes('Customers'), `${salesVariant} should get Customers access automatically`);
    assert.equal(perms.read.includes('D2C_Orders'), false, `${salesVariant} should focus on B2B & IndiaMART, not D2C`);
    assert.equal(perms.read.includes('Audit_Logs'), false);
  }
  const app = readRepo('frontend/src/App.tsx');
  assert.match(app, /const SALES_ONLY_PLATFORMS = new Set\(\['IndiaMART'\]\)/);
  assert.match(app, /B2B Website/);
  assert.match(app, /\['Sales & CRM', 'Team & Reports'\]\.includes\(item\.name\)/);
  assert.ok(security.getPermissionSnapshot_({ role: 'KARIGAR', roleId: '' }).read.includes('Production_Bundles'));
  assert.ok(security.getPermissionSnapshot_({ role: 'ACCOUNTS_EXECUTIVE', roleId: '' }).read.includes('Finance'));
  assert.ok(security.getPermissionSnapshot_({ role: 'WAREHOUSE_MANAGER', roleId: '' }).read.includes('Inventory'));

  // Daily_Reports must be available (read + create) across core team roles
  for (const roleWithDailyReport of ['SUPERVISOR', 'WORKER', 'KARIGAR', 'ACCOUNTANT', 'SALES_TEAM', 'STORE_MANAGER', 'EMPLOYEE']) {
    const drPerms = security.getPermissionSnapshot_({ role: roleWithDailyReport, roleId: '' });
    assert.ok(drPerms.read.includes('Daily_Reports'), `${roleWithDailyReport} should read Daily_Reports`);
    assert.ok(drPerms.create.includes('Daily_Reports'), `${roleWithDailyReport} should create Daily_Reports`);
  }
  // Attendance must be Admin-only across all non-admin role policies
  for (const nonAdmin of ['SUPERVISOR', 'WORKER', 'KARIGAR', 'ACCOUNTANT', 'SALES_TEAM', 'STORE_MANAGER', 'EMPLOYEE', 'BACK_OFFICE', 'ECOMMERCE_EXECUTIVE']) {
    const perms = security.getPermissionSnapshot_({ role: nonAdmin, roleId: '' });
    for (const op of ['read', 'create', 'update', 'write', 'approve', 'upload']) {
      assert.equal(perms[op].includes('Attendance'), false, `${nonAdmin} must not have ${op} access to Attendance`);
    }
  }
});

test('non-admin role restrictions block privileged writes even with custom roleId grants', () => {
  const security = loadSecuritySandbox();
  const granted = {
    read: ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Inventory_Transactions', 'Sales_Targets', 'Finance'],
    create: ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Inventory_Transactions', 'Sales_Targets', 'Finance'],
    update: ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Inventory_Transactions', 'Sales_Targets', 'Finance'],
    write: ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Inventory_Transactions', 'Sales_Targets', 'Finance'],
    approve: ['Finance'],
    upload: ['Finance'],
  };
  const restricted = security.applyRoleModuleRestrictions_({ role: 'ACCOUNTANT', roleId: 'ROLE-ACC' }, granted);
  for (const mod of ['Users', 'Roles', 'Permissions', 'Audit_Logs', 'Inventory', 'Sales_Targets']) {
    assert.equal(restricted.create.includes(mod), false);
    assert.equal(restricted.update.includes(mod), false);
  }
  assert.equal(restricted.update.includes('Inventory_Transactions'), false);
  assert.equal(restricted.read.includes('Sales_Targets'), false);

  // Even with explicit D2C_Orders grant, SALES roles must never see or touch D2C_Orders
  const salesWithD2c = {
    read: ['B2B_Orders', 'D2C_Orders', 'Marketplace_Orders', 'Leads'],
    create: ['B2B_Orders', 'D2C_Orders'],
    update: ['B2B_Orders', 'D2C_Orders'],
    write: ['B2B_Orders', 'D2C_Orders'],
    approve: ['D2C_Orders'],
    upload: ['D2C_Orders'],
  };
  const salesRestricted = security.applyRoleModuleRestrictions_({ role: 'SALES_TEAM', roleId: 'ROLE-SALES' }, salesWithD2c);
  for (const op of ['read', 'create', 'update', 'write', 'approve', 'upload']) {
    assert.equal(salesRestricted[op].includes('D2C_Orders'), false, `SALES_TEAM must not have ${op} access to D2C_Orders`);
  }
  assert.equal(salesRestricted.read.includes('B2B_Orders'), true);
});

test('BundleScannerPanel supports native Camera QR/Barcode scan with cleanup and safe fallback', () => {
  const src = readRepo('frontend/src/ModuleScreen.tsx');
  assert.match(src, /function CameraScanModal\(/);
  assert.match(src, /BarcodeDetector/);
  assert.match(src, /getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
  assert.match(src, /not supported in this browser/i);
});

test('App wires role-aware QuickActionsBar, user-scoped recent modules, and read-only ErpAssistantPanel', () => {
  const app = readRepo('frontend/src/App.tsx');
  const assistant = readRepo('frontend/src/ErpAssistantPanel.tsx');
  assert.match(app, /function QuickActionsBar\(/);
  assert.match(app, /mahalaxmi_recent_modules:/);
  assert.match(app, /localStorage\.removeItem\(recentStorageKey\)/);
  assert.match(app, /<ErpAssistantPanel/);
  assert.equal(/saveRecord|deleteRecord|postInventoryMovement/.test(assistant), false, 'Assistant must stay strictly read-only');
  assert.match(assistant, /never guesses or modifies records/i);
});

test('Leads workflow supports Status dropdown, Next Follow-up datetime picker, server validation, and live reminders', () => {
  const config = readRepo('Config.gs');
  const db = readRepo('Database.gs');
  const moduleScreen = readRepo('frontend/src/ModuleScreen.tsx');
  const app = readRepo('frontend/src/App.tsx');
  const notifier = readRepo('frontend/src/LeadFollowupNotifier.tsx');

  assert.match(config, /Leads: \[[^\]]*'Next_Followup_At', 'Followup_Notes'/);
  assert.match(db, /Select a Next Follow-up date and time when Status is Next Follow-up\./);
  assert.match(db, /Lead Follow-up: /);
  assert.match(moduleScreen, /const LEAD_STATUS_OPTIONS/);
  assert.match(moduleScreen, /type="datetime-local"/);
  assert.match(moduleScreen, /toDateTimeLocalInput/);
  assert.match(moduleScreen, /lead-followup-reminders/);
  assert.match(app, /<LeadFollowupNotifier/);
  assert.match(notifier, /Follow-up due now/);
  assert.match(notifier, /new Notification\(/);
  assert.match(notifier, /canCheckCustomers/);
});

test('convertLeadToCustomer is registered end-to-end, prevents duplicates, and moves follow-ups to Customers', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    assert.match(readRepo(file), /convertLeadToCustomer/, `${file} must expose convertLeadToCustomer`);
  }
  const config = readRepo('Config.gs');
  assert.match(config, /Customers: \[[^\]]*'Lead_ID', 'Customer_Status', 'Next_Followup_At', 'Followup_Notes'/);
  const db = readRepo('Database.gs');
  assert.match(db, /function convertLeadToCustomer\(/);
  assert.match(db, /alreadyConverted: true/);
  assert.match(db, /A customer with the same email or phone already exists/);
  assert.match(db, /Status: 'WON'/);
  const moduleScreen = readRepo('frontend/src/ModuleScreen.tsx');
  assert.match(moduleScreen, /const CUSTOMER_STATUS_OPTIONS/);
  assert.match(moduleScreen, /To Customer/);
});
