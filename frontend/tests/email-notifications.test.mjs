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

function loadEmailSandbox(overrides = {}) {
  const sent = [];
  const audits = [];
  let quota = overrides.quota ?? 50;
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
    Utilities: {
      getUuid: () => 'uuid-test-1',
      formatDate: () => '2026-12-24',
    },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    MailApp: {
      getRemainingDailyQuota: () => quota,
      sendEmail: (opts) => {
        sent.push(opts);
        quota -= 1;
      },
    },
    getIdentity_: () => 'sales@mahalaxmi.test',
    getRoleProfile_: () => ({ role: 'SALES_TEAM', email: 'sales@mahalaxmi.test' }),
    getPermissionSnapshot_: () => ({
      read: ['Leads', 'Customers', 'Quotations'],
      create: ['Leads'],
      update: ['Leads'],
    }),
    getSpreadsheet_: () => ({ getSheetByName: () => null }),
    appendAuditLog_: (...args) => { audits.push(args); },
    getEmployeeId_: (e) => e,
    requireAdmin_: () => {
      throw new Error('Administrator access is required for this operation.');
    },
    getBusinessAlerts: () => ({
      pendingOrdersCount: 4,
      pendingDispatchCount: 2,
      pendingProductionCount: 3,
      activeBundlesCount: 5,
      lowStockCount: 1,
      machineAlertsCount: 0,
    }),
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(readRepo('Config.gs'), context);
  vm.runInContext(readRepo('Operations.gs'), context);
  if (overrides.getBusinessAlerts) {
    context.getBusinessAlerts = overrides.getBusinessAlerts;
  } else {
    context.getBusinessAlerts = () => ({
      pendingOrdersCount: 4,
      pendingDispatchCount: 2,
      pendingProductionCount: 3,
      activeBundlesCount: 5,
      lowStockCount: 1,
      machineAlertsCount: 0,
    });
  }
  return { context, sent, audits };
}

test('sendErpEmail and sendDailySummaryEmail are registered across backend, proxy, vite dev, and client API', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    const src = readRepo(file);
    assert.match(src, /sendErpEmail/, `${file} must register sendErpEmail`);
    assert.match(src, /sendDailySummaryEmail/, `${file} must register sendDailySummaryEmail`);
  }
  const manifest = JSON.parse(readRepo('appsscript.json'));
  assert.ok(
    Array.isArray(manifest.oauthScopes) && manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'),
    'appsscript.json must include script.send_mail scope for MailApp',
  );
});

test('sendErpEmail validates recipient/subject/message, escapes HTML, enforces permissions, and logs audit', () => {
  const { context, sent, audits } = loadEmailSandbox();

  // Unauthorized module blocked for non-admin
  assert.throws(() => context.sendErpEmail({
    moduleName: 'Finance',
    to: 'party@example.com',
    subject: 'Test',
    message: 'Hello',
  }), /not permitted/i);

  // Invalid email blocked
  assert.throws(() => context.sendErpEmail({
    moduleName: 'Leads',
    to: 'not-an-email',
    subject: 'Hi',
    message: 'Hello',
  }), /valid recipient email/i);

  // Valid send escapes HTML & logs audit
  const res = context.sendErpEmail({
    moduleName: 'Leads',
    recordId: 'LEAD-1',
    to: 'Buyer@Example.com',
    subject: 'Quote\r\nUpdate',
    message: 'Hello <script>alert(1)</script>!',
  });
  assert.equal(res.sent, true);
  assert.equal(res.to, 'buyer@example.com');
  assert.equal(res.remainingDailyQuota, 49);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].subject, 'Quote Update');
  assert.equal(sent[0].htmlBody.includes('<script>'), false);
  assert.match(sent[0].htmlBody, /&lt;script&gt;/);
  assert.equal(audits.length, 1);
  assert.equal(audits[0][1], 'SEND_EMAIL');
});

test('sendErpEmail blocks when daily MailApp quota is exhausted', () => {
  const { context } = loadEmailSandbox({ quota: 0 });
  assert.throws(() => context.sendErpEmail({
    moduleName: 'Leads',
    to: 'buyer@example.com',
    subject: 'Update',
    message: 'Hi',
  }), /quota is exhausted/i);
});

test('sendDailySummaryEmail sends summary strictly to admin', () => {
  const nonAdmin = loadEmailSandbox();
  assert.throws(() => nonAdmin.context.sendDailySummaryEmail(), /Administrator/i);

  const admin = loadEmailSandbox({
    requireAdmin_: () => 'admin@mahalaxmi.test',
    getIdentity_: () => 'admin@mahalaxmi.test',
    getRoleProfile_: () => ({ role: 'ADMIN', email: 'admin@mahalaxmi.test' }),
  });
  const res = admin.context.sendDailySummaryEmail();
  assert.equal(res.sent, true);
  assert.equal(admin.sent[0].to, 'admin@mahalaxmi.test');
  assert.match(admin.sent[0].body, /Pending Orders: 4/);
  assert.match(admin.sent[0].body, /Low Stock Items: 1/);
});

test('ModuleScreen provides Email action and EmailComposeModal with smart templates', () => {
  const src = readRepo('frontend/src/ModuleScreen.tsx');
  assert.match(src, /const EMAIL_SUPPORTED_MODULES = new Set/);
  assert.match(src, /function buildEmailTemplate\(/);
  assert.match(src, /function EmailComposeModal\(/);
  assert.match(src, /'sendErpEmail'/);
});
