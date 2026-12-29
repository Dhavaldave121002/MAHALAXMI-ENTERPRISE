function setupDatabaseTriggers() {
  requireAdmin_();
  setupDatabaseSheets();
  const spreadsheet = getSpreadsheet_();
  const triggers = ScriptApp.getProjectTriggers();
  const exists = triggers.some(function (trigger) {
    return trigger.getHandlerFunction() === 'auditDatabaseEdit';
  });
  if (!exists) {
    ScriptApp.newTrigger('auditDatabaseEdit').forSpreadsheet(spreadsheet).onEdit().create();
  }
  return { editAuditTriggerInstalled: true };
}

function auditDatabaseEdit(event) {
  if (!event || !event.range) throw new Error('This audit handler must run from its spreadsheet edit trigger.');
  const sheet = event.range.getSheet();
  const sheetName = sheet.getName();
  if (!DATA_SCHEMAS[sheetName] || sheetName === 'Audit_Logs') return;
  const firstRow = Math.max(2, event.range.getRow());
  const lastRow = event.range.getLastRow();
  if (lastRow < firstRow) return;

  const headers = getHeaderMap_(sheet);
  const actor = Session.getActiveUser().getEmail().toLowerCase() || 'UNAVAILABLE';
  const employeeId = actor === 'UNAVAILABLE' ? actor : getEmployeeId_(actor);
  const timestamp = new Date();
  bumpDataRevision_(sheetName);
  for (let rowNumber = firstRow; rowNumber <= lastRow; rowNumber += 1) {
    const current = getRowObject_(sheet, rowNumber, headers);
    if (Object.keys(current).every(function (key) { return current[key] === '' || current[key] === null; })) continue;
    const mutable = {};
    if (headers.ID && !current.ID) mutable.ID = Utilities.getUuid();
    if (headers.Created_At && !current.Created_At) mutable.Created_At = timestamp;
    if (headers.Updated_At) mutable.Updated_At = timestamp;
    if (headers.Employee_ID) mutable.Employee_ID = employeeId;
    Object.keys(mutable).forEach(function (field) {
      sheet.getRange(rowNumber, headers[field]).setValue(mutable[field]);
    });
    Object.keys(mutable).forEach(function (field) {
      current[field] = mutable[field];
    });
    appendAuditLog_(actor, 'SHEET_EDIT', sheetName, String(current.ID || ''), null, current);
  }
}

const ROLE_DAILY_TASK_TEMPLATES_ = {
  SALES: [
    { title: 'Follow up due Leads & Quotations', desc: 'Call due NEXT_FOLLOWUP leads, update status, and send pending quotations.', priority: 'HIGH' },
    { title: 'Update B2B & IndiaMART Inquiries', desc: 'Respond to new B2B/IndiaMART inquiries and submit Daily Report.', priority: 'MEDIUM' },
  ],
  ACCOUNTS: [
    { title: 'Reconcile Receipts, Expenses & Invoices', desc: 'Verify today\'s payment receipts, GST invoices, and expense entries.', priority: 'HIGH' },
    { title: 'Review Outstanding Payables & Receivables', desc: 'Follow up overdue customer balances and update Daily Report.', priority: 'MEDIUM' },
  ],
  SUPERVISOR: [
    { title: 'Assign Shift Targets & Monitor Bundles', desc: 'Allocate worker/machine targets, inspect QC batches, and clear bottlenecks.', priority: 'HIGH' },
    { title: 'Verify Daily Production & Wastage', desc: 'Review shift output, machine downtime logs, and submit Daily Report.', priority: 'MEDIUM' },
  ],
  WORKER: [
    { title: 'Complete Assigned Production / Cutting', desc: 'Scan bundle QR, enter accurate shift quantity, and report any machine issue.', priority: 'HIGH' },
  ],
  STORE_MANAGER: [
    { title: 'Verify Stock Inward / Outward & Low Stock', desc: 'Process GRN receipts, dispatch reservations, and check low-stock alerts.', priority: 'HIGH' },
    { title: 'Audit Transfers & Daily Store Report', desc: 'Confirm RAW_PRODUCTION to FINISHED_GOODS transfers and submit Daily Report.', priority: 'MEDIUM' },
  ],
  ECOMMERCE_EXECUTIVE: [
    { title: 'Process D2C & Marketplace Orders', desc: 'Verify new Shopify/marketplace orders, SKU mapping, and dispatch handoff.', priority: 'HIGH' },
  ],
  BACK_OFFICE: [
    { title: 'Coordinate POs, GRN & Production Entries', desc: 'Keep purchase orders, material receipts, and QC records up to date.', priority: 'HIGH' },
  ],
  EMPLOYEE: [
    { title: 'Complete Daily Assigned Tasks & Report', desc: 'Finish scheduled work items and submit Daily Report before shift end.', priority: 'MEDIUM' },
  ],
};

function resolveRoleTaskTemplates_(roleName) {
  const r = String(roleName || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (ROLE_DAILY_TASK_TEMPLATES_[r]) return ROLE_DAILY_TASK_TEMPLATES_[r];
  if (r.indexOf('SALES') === 0) return ROLE_DAILY_TASK_TEMPLATES_.SALES;
  if (r.indexOf('ACCOUNT') === 0) return ROLE_DAILY_TASK_TEMPLATES_.ACCOUNTS;
  if (r.indexOf('STORE') === 0 || r.indexOf('INVENTORY') === 0 || r.indexOf('WAREHOUSE') === 0) return ROLE_DAILY_TASK_TEMPLATES_.STORE_MANAGER;
  if (r.indexOf('WORKER') === 0 || r.indexOf('OPERATOR') === 0 || r.indexOf('KARIGAR') === 0) return ROLE_DAILY_TASK_TEMPLATES_.WORKER;
  if (r.indexOf('ECOM') === 0 || r.indexOf('E_COMMERCE') === 0) return ROLE_DAILY_TASK_TEMPLATES_.ECOMMERCE_EXECUTIVE;
  return ROLE_DAILY_TASK_TEMPLATES_.EMPLOYEE;
}

function generateMonthlyTasksForUser_(email, roleName, employeeRecordId, actorEmail, monthStr) {
  const sheet = getSpreadsheet_().getSheetByName('Tasks');
  if (!sheet) return 0;
  const headers = getHeaderMap_(sheet);
  const colKeys = Object.keys(headers);
  if (!colKeys.length || !headers.Task_Title || !headers.Due_Date || !headers.Assigned_Employee_ID) return 0;

  const tz = (typeof Session !== 'undefined' && typeof Session.getScriptTimeZone === 'function' && Session.getScriptTimeZone())
    ? Session.getScriptTimeZone()
    : 'Asia/Kolkata';
  const now = new Date();
  let year = now.getFullYear();
  let monthIdx = now.getMonth();
  let startDay = now.getDate();

  if (monthStr && /^\d{4}-\d{2}$/.test(String(monthStr))) {
    const parts = String(monthStr).split('-');
    year = Number(parts[0]);
    monthIdx = Number(parts[1]) - 1;
    if (year !== now.getFullYear() || monthIdx !== now.getMonth()) startDay = 1;
  }

  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const templates = resolveRoleTaskTemplates_(roleName);
  const assignee = String(employeeRecordId || email || '').trim();
  const creator = typeof getEmployeeId_ === 'function' ? getEmployeeId_(actorEmail || email) : (actorEmail || email);
  const rows = [];

  for (let day = startDay; day <= daysInMonth; day += 1) {
    const dateObj = new Date(year, monthIdx, day);
    if (dateObj.getDay() === 0) continue; // Skip Sunday
    const dueStr = typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function'
      ? Utilities.formatDate(dateObj, tz, 'yyyy-MM-dd')
      : (year + '-' + String(monthIdx + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0'));

    templates.forEach(function (tpl) {
      const taskObj = {
        ID: typeof Utilities !== 'undefined' ? Utilities.getUuid() : ('TSK-' + day + '-' + rows.length),
        Created_At: now,
        Updated_At: now,
        Employee_ID: creator,
        Task_Title: tpl.title,
        Description: tpl.desc,
        Assigned_Employee_ID: assignee,
        Due_Date: dueStr,
        Status: 'PENDING',
        Priority: tpl.priority,
      };
      rows.push(colKeys.map(function (k) {
        const val = taskObj[k] === undefined ? '' : taskObj[k];
        return typeof safeSheetValue_ === 'function' ? safeSheetValue_(val) : val;
      }));
    });
  }

  if (!rows.length) return 0;
  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rows.length, colKeys.length).setValues(rows);
  if (typeof bumpDataRevision_ === 'function') bumpDataRevision_('Tasks');
  return rows.length;
}

function setupDailyTaskTrigger() {
  requireAdmin_();
  const triggers = ScriptApp.getProjectTriggers();
  const exists = triggers.some(function (trigger) {
    return trigger.getHandlerFunction() === 'sendDailyTaskDigestAndCarryForward';
  });
  if (!exists) {
    ScriptApp.newTrigger('sendDailyTaskDigestAndCarryForward')
      .timeBased()
      .everyDays(1)
      .atHour(8)
      .create();
  }
  return { dailyTaskTriggerInstalled: true, hour: '08:00-09:00' };
}

function buildEmployeeEmailMap_(spreadsheet) {
  const map = {};
  const empSheet = spreadsheet.getSheetByName('Employees');
  if (empSheet && empSheet.getLastRow() > 1) {
    const h = getHeaderMap_(empSheet);
    if (h.ID && h.Email) {
      const rows = empSheet.getRange(2, 1, empSheet.getLastRow() - 1, empSheet.getLastColumn()).getValues();
      rows.forEach(function (r) {
        const id = String(r[h.ID - 1] || '').trim();
        const loginEmail = String(r[h.Email - 1] || '').trim().toLowerCase();
        const actualEmail = h.Notification_Email ? String(r[h.Notification_Email - 1] || '').trim().toLowerCase() : '';
        const target = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(actualEmail)
          ? actualEmail
          : (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail) ? loginEmail : '');
        if (id && target) map[id] = target;
        if (loginEmail && target) map[loginEmail] = target;
      });
    }
  }
  return map;
}

function ensureNextMonthTasksIfDue_(spreadsheet, now, tz) {
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (now.getDate() < daysInMonth - 1) return 0; // Run only on last 2 days of month

  const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextMonthStr = typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function'
    ? Utilities.formatDate(nextDate, tz, 'yyyy-MM')
    : (nextDate.getFullYear() + '-' + String(nextDate.getMonth() + 1).padStart(2, '0'));

  const taskSheet = spreadsheet.getSheetByName('Tasks');
  const usersSheet = spreadsheet.getSheetByName('Users');
  const rolesSheet = spreadsheet.getSheetByName('Roles');
  if (!taskSheet || !usersSheet || !rolesSheet || usersSheet.getLastRow() < 2) return 0;

  const existingAssignees = {};
  if (taskSheet.getLastRow() > 1) {
    const th = getHeaderMap_(taskSheet);
    if (th.Assigned_Employee_ID && th.Due_Date) {
      const tRows = taskSheet.getRange(2, 1, taskSheet.getLastRow() - 1, taskSheet.getLastColumn()).getValues();
      tRows.forEach(function (r) {
        const due = r[th.Due_Date - 1];
        const dueStr = due instanceof Date && !isNaN(due.getTime())
          ? (typeof Utilities !== 'undefined' ? Utilities.formatDate(due, tz, 'yyyy-MM') : due.toISOString().slice(0, 7))
          : String(due || '').slice(0, 7);
        if (dueStr === nextMonthStr) {
          existingAssignees[String(r[th.Assigned_Employee_ID - 1] || '').trim()] = true;
        }
      });
    }
  }

  const rh = getHeaderMap_(rolesSheet);
  const roleNameById = {};
  if (rolesSheet.getLastRow() > 1 && rh.ID && rh.Role_Name) {
    rolesSheet.getRange(2, 1, rolesSheet.getLastRow() - 1, rolesSheet.getLastColumn()).getValues().forEach(function (r) {
      roleNameById[String(r[rh.ID - 1] || '')] = String(r[rh.Role_Name - 1] || '');
    });
  }

  const uh = getHeaderMap_(usersSheet);
  let totalCreated = 0;
  usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, usersSheet.getLastColumn()).getValues().forEach(function (u) {
    if (uh.Status && String(u[uh.Status - 1] || '').toUpperCase() !== 'ACTIVE') return;
    const email = uh.Email ? String(u[uh.Email - 1] || '').trim().toLowerCase() : '';
    const empId = uh.Employee_Record_ID ? String(u[uh.Employee_Record_ID - 1] || '').trim() : '';
    const roleId = uh.Role_ID ? String(u[uh.Role_ID - 1] || '') : '';
    const assignee = empId || email;
    if (!assignee || existingAssignees[assignee]) return;
    totalCreated += generateMonthlyTasksForUser_(email, roleNameById[roleId] || 'EMPLOYEE', empId, 'SYSTEM_SCHEDULER', nextMonthStr);
  });
  return totalCreated;
}

function sendDailyTaskDigestAndCarryForward() {
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getSheetByName('Tasks');
  if (!sheet || sheet.getLastRow() < 2) return { carriedForward: 0, emailsSent: 0 };

  const tz = (typeof Session !== 'undefined' && typeof Session.getScriptTimeZone === 'function' && Session.getScriptTimeZone())
    ? Session.getScriptTimeZone()
    : 'Asia/Kolkata';
  const now = new Date();
  const today = typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function'
    ? Utilities.formatDate(now, tz, 'yyyy-MM-dd')
    : now.toISOString().slice(0, 10);

  const headers = getHeaderMap_(sheet);
  if (!headers.Due_Date || !headers.Status || !headers.Assigned_Employee_ID || !headers.Task_Title) {
    return { carriedForward: 0, emailsSent: 0 };
  }

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const rows = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const empEmailMap = buildEmployeeEmailMap_(spreadsheet);
  const tasksByEmail = {};
  let carriedForward = 0;

  rows.forEach(function (row, idx) {
    const status = String(row[headers.Status - 1] || 'PENDING').trim().toUpperCase();
    if (status === 'COMPLETED' || status === 'DONE' || status === 'CANCELLED') return;

    const rawDue = row[headers.Due_Date - 1];
    const dueStr = rawDue instanceof Date && !isNaN(rawDue.getTime())
      ? (typeof Utilities !== 'undefined' ? Utilities.formatDate(rawDue, tz, 'yyyy-MM-dd') : rawDue.toISOString().slice(0, 10))
      : String(rawDue || '').trim().slice(0, 10);
    if (!dueStr || dueStr > today) return;

    let isCarried = false;
    if (dueStr < today) {
      isCarried = true;
      carriedForward += 1;
      sheet.getRange(idx + 2, headers.Due_Date).setValue(today);
      if (headers.Updated_At) sheet.getRange(idx + 2, headers.Updated_At).setValue(now);
      if (headers.Description) {
        const oldDesc = String(row[headers.Description - 1] || '');
        if (oldDesc.indexOf('[Carried from ' + dueStr + ']') === -1) {
          const nextDesc = ('[Carried from ' + dueStr + '] ' + oldDesc).trim().slice(0, 500);
          sheet.getRange(idx + 2, headers.Description).setValue(
            typeof safeSheetValue_ === 'function' ? safeSheetValue_(nextDesc) : nextDesc
          );
        }
      }
    }

    const assignee = String(row[headers.Assigned_Employee_ID - 1] || '').trim();
    const recipient = empEmailMap[assignee]
      || empEmailMap[assignee.toLowerCase()]
      || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(assignee.toLowerCase()) ? assignee.toLowerCase() : '');
    if (!recipient) return;

    if (!tasksByEmail[recipient]) tasksByEmail[recipient] = [];
    tasksByEmail[recipient].push({
      title: String(row[headers.Task_Title - 1] || 'Task'),
      priority: headers.Priority ? String(row[headers.Priority - 1] || 'MEDIUM') : 'MEDIUM',
      carried: isCarried,
      fromDate: dueStr,
    });
  });

  if (carriedForward > 0 && typeof bumpDataRevision_ === 'function') {
    bumpDataRevision_('Tasks');
  }

  let emailsSent = 0;
  if (typeof MailApp !== 'undefined' && typeof MailApp.sendEmail === 'function') {
    Object.keys(tasksByEmail).forEach(function (recipient) {
      const quota = typeof MailApp.getRemainingDailyQuota === 'function' ? MailApp.getRemainingDailyQuota() : 100;
      if (quota <= 0) return;
      const list = tasksByEmail[recipient];
      const listHtml = list.map(function (t) {
        const badge = t.carried
          ? '<span style="background:#fff3d6;color:#8c5508;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:700">CARRIED FROM ' + escapeEmailHtml_(t.fromDate) + '</span> '
          : '';
        return '<li style="margin:6px 0">' + badge + '<strong>' + escapeEmailHtml_(t.title) + '</strong> <span style="color:#67798f;font-size:11px">(' + escapeEmailHtml_(t.priority) + ')</span></li>';
      }).join('');
      const htmlBody = '<div style="font-family:Arial,sans-serif;background:#f3f6fa;padding:18px">'
        + '<div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #dfe6ef;border-radius:12px;overflow:hidden">'
        + '<div style="background:linear-gradient(105deg,#082958,#184d86);color:#fff;padding:16px 20px">'
        + '<div style="font-size:11px;letter-spacing:1.3px;opacity:.85;font-weight:700">MAHALAXMI ENTERPRISE · DAILY TASKS</div>'
        + '<div style="font-size:17px;font-weight:700;margin-top:3px">Your Tasks for ' + escapeEmailHtml_(today) + '</div></div>'
        + '<div style="padding:18px 20px;color:#172d4a;font-size:13px;line-height:1.55">'
        + '<p style="margin:0 0 10px">Good morning! Here are your <strong>' + list.length + '</strong> pending/scheduled task(s) for today:</p>'
        + '<ul style="margin:0 0 14px;padding-left:18px">' + listHtml + '</ul>'
        + '<p style="margin:0;color:#5a6e85;font-size:12px">Open Mahalaxmi ERP to mark tasks COMPLETED as you finish them.</p>'
        + '</div></div></div>';
      try {
        MailApp.sendEmail({
          to: recipient,
          subject: 'Mahalaxmi ERP — Today\'s Tasks (' + today + ' · ' + list.length + ')',
          body: 'Good morning!\n\nTasks for ' + today + ':\n' + list.map(function (t) {
            return '- ' + (t.carried ? '[CARRIED] ' : '') + t.title + ' (' + t.priority + ')';
          }).join('\n'),
          htmlBody: htmlBody,
          name: 'Mahalaxmi Enterprise ERP',
        });
        emailsSent += 1;
      } catch (_ignoredMail) { /* continue to next user */ }
    });
  }

  const nextMonthTasksCreated = ensureNextMonthTasksIfDue_(spreadsheet, now, tz);
  return { carriedForward: carriedForward, emailsSent: emailsSent, nextMonthTasksCreated: nextMonthTasksCreated, today: today };
}

function setupDailyLeadImportTrigger() {
  requireAdmin_();
  const triggers = ScriptApp.getProjectTriggers();
  const exists = triggers.some(function (t) {
    return t.getHandlerFunction() === 'runDailyAutoLeadImport';
  });
  if (!exists) {
    ScriptApp.newTrigger('runDailyAutoLeadImport')
      .timeBased()
      .everyDays(1)
      .atHour(10)
      .create();
  }
  return { dailyLeadImportTriggerInstalled: true, hour: 10 };
}

function runDailyAutoLeadImport() {
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getSheetByName('Leads');
  if (!sheet) return { ok: false, reason: 'Leads sheet not found' };
  const rows = sheet.getDataRange().getValues();
  const headers = rows[0] || [];
  const phoneIdx = headers.indexOf('phone');
  const existingPhones = {};
  if (phoneIdx !== -1) {
    for (let i = 1; i < rows.length; i += 1) {
      const p = String(rows[i][phoneIdx] || '').replace(/\D/g, '');
      if (p) existingPhones[p] = true;
    }
  }
  return { ok: true, existingLeadCount: Math.max(0, rows.length - 1), uniquePhones: Object.keys(existingPhones).length };
}
