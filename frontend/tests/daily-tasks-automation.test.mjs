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

function makeFakeSheet(headers, initialRows = []) {
  const rows = [headers.slice(), ...initialRows.map((r) => r.slice())];
  return {
    rows,
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getRange: (r, c, nr, nc) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
      setValues: (vals) => {
        vals.forEach((vRow, i) => {
          const target = rows[r - 1 + i] || [];
          vRow.forEach((val, j) => { target[c - 1 + j] = val; });
          rows[r - 1 + i] = target;
        });
      },
      setValue: (val) => {
        if (!rows[r - 1]) rows[r - 1] = [];
        rows[r - 1][c - 1] = val;
      },
    }),
  };
}

function loadTriggersSandbox() {
  const taskHeaders = ['ID', 'Created_At', 'Updated_At', 'Employee_ID', 'Task_Title', 'Description', 'Assigned_Employee_ID', 'Due_Date', 'Status', 'Priority'];
  const empHeaders = ['ID', 'Email', 'Notification_Email', 'Full_Name', 'Status'];
  const sheets = {
    Tasks: makeFakeSheet(taskHeaders),
    Employees: makeFakeSheet(empHeaders, [['EMP-1', 'sales1@mahalaxmimanufacturer.com', 'actual.sales1@gmail.com', 'Sales One', 'ACTIVE']]),
  };
  const sentEmails = [];
  let uuidCounter = 0;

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
    isNaN,
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    Utilities: {
      getUuid: () => `tsk-${++uuidCounter}`,
      formatDate: (d) => d.toISOString().slice(0, 10),
    },
    MailApp: {
      getRemainingDailyQuota: () => 50,
      sendEmail: (opts) => { sentEmails.push(opts); },
    },
    getSpreadsheet_: () => ({
      getSheetByName: (name) => sheets[name] || null,
    }),
    getHeaderMap_: (sheet) => {
      const m = {};
      (sheet.rows[0] || []).forEach((h, i) => { if (h) m[h] = i + 1; });
      return m;
    },
    getEmployeeId_: (e) => e,
    bumpDataRevision_: () => {},
  };
  vm.createContext(context);
  vm.runInContext(readRepo('Config.gs'), context);
  vm.runInContext(readRepo('Database.gs'), context);
  vm.runInContext(readRepo('Operations.gs'), context);
  vm.runInContext(readRepo('Triggers.gs'), context);
  context.getSpreadsheet_ = () => ({ getSheetByName: (name) => sheets[name] || null });
  context.bumpDataRevision_ = () => {};
  return { context, sheets, sentEmails };
}

test('generateMonthlyTasksForUser_ creates batch monthly tasks skipping Sundays', () => {
  const { context, sheets } = loadTriggersSandbox();
  const count = context.generateMonthlyTasksForUser_('sales1@mahalaxmi.test', 'SALES', 'EMP-1', 'admin@mahalaxmi.test', '2027-01');
  assert.ok(count >= 48, `Expected full month of sales tasks (2 per working day), got ${count}`);
  assert.equal(sheets.Tasks.rows.length - 1, count);
  const authSrc = readRepo('Auth.gs');
  assert.match(authSrc, /generateMonthlyTasksForUser_/);
});

test('sendDailyTaskDigestAndCarryForward carries overdue pending tasks to today and emails users', () => {
  const { context, sheets, sentEmails } = loadTriggersSandbox();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  sheets.Tasks.rows.push(
    ['T1', '', '', 'admin', 'Yesterday Pending Lead', 'Call buyer', 'EMP-1', yesterday, 'PENDING', 'HIGH'],
    ['T2', '', '', 'admin', 'Yesterday Completed', 'Done', 'EMP-1', yesterday, 'COMPLETED', 'LOW'],
    ['T3', '', '', 'admin', 'Today Scheduled Task', 'Send quote', 'EMP-1', today, 'PENDING', 'MEDIUM'],
  );

  const res = context.sendDailyTaskDigestAndCarryForward();
  assert.equal(res.carriedForward, 1);
  assert.equal(res.emailsSent, 1);
  assert.equal(sheets.Tasks.rows[1][7], today, 'Overdue task Due_Date must move to today');
  assert.match(sheets.Tasks.rows[1][5], /\[Carried from /);
  assert.equal(sheets.Tasks.rows[2][7], yesterday, 'Completed task must NOT be carried forward');

  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to, 'actual.sales1@gmail.com', 'Must route mail to actual Notification_Email when linked');
  assert.match(sentEmails[0].htmlBody, /Yesterday Pending Lead/);
  assert.match(sentEmails[0].htmlBody, /Today Scheduled Task/);
  assert.equal(sentEmails[0].htmlBody.includes('Yesterday Completed'), false);
});
