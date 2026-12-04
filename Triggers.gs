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
