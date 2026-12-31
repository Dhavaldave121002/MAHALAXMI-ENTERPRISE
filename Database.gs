function setupMasterSpreadsheet() {
  requireAdmin_();
  const root = getOrCreateRootFolder_();
  const properties = PropertiesService.getScriptProperties();
  let spreadsheet = null;
  const savedId = properties.getProperty('MASTER_SPREADSHEET_ID');
  if (savedId) spreadsheet = SpreadsheetApp.openById(savedId);

  if (!spreadsheet) {
    const files = DriveApp.getFilesByName(STORAGE_CONFIG.spreadsheetName);
    while (files.hasNext()) {
      const file = files.next();
      if (file.getMimeType() === MimeType.GOOGLE_SHEETS) {
        spreadsheet = SpreadsheetApp.openById(file.getId());
        break;
      }
    }
  }

  if (!spreadsheet) spreadsheet = SpreadsheetApp.create(STORAGE_CONFIG.spreadsheetName);
  DriveApp.getFileById(spreadsheet.getId()).moveTo(root);
  properties.setProperty('MASTER_SPREADSHEET_ID', spreadsheet.getId());
  return { spreadsheetId: spreadsheet.getId(), url: spreadsheet.getUrl() };
}

function setupDatabaseSheets() {
  requireAdmin_();
  setupMasterSpreadsheet();
  const spreadsheet = getSpreadsheet_();
  const sheetNames = Object.keys(DATA_SCHEMAS);
  const firstSheet = spreadsheet.getSheets()[0];

  if (firstSheet && firstSheet.getName() === 'Sheet1' && !spreadsheet.getSheetByName(sheetNames[0])) {
    const firstSheetValues = firstSheet.getDataRange().getValues();
    const isEmpty = firstSheetValues.length === 1 && firstSheetValues[0].every(function (cell) {
      return cell === '' || cell === null;
    });
    if (isEmpty) firstSheet.setName(sheetNames[0]);
  }

  sheetNames.forEach(function (sheetName) {
    const sheet = spreadsheet.getSheetByName(sheetName) || spreadsheet.insertSheet(sheetName);
    ensureHeaders_(sheet, getExpectedHeaders_(sheetName));
    sheet.setFrozenRows(1);
  });
  ensureBackOfficeRole_(spreadsheet);
  setupPrivateAuthSheets_();

  return { spreadsheetId: spreadsheet.getId(), tabs: sheetNames };
}

function ensureBackOfficeRole_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName('Roles');
  const headers = getHeaderMap_(sheet);
  if (!headers.ID || !headers.Role_Name || !headers.Description || !headers.Status) {
    throw new Error('Database tab Roles is missing required columns. Run setupDatabaseSheets().');
  }
  const rows = sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues()
    : [];
  const roleExists = rows.some(function (row) {
    return String(row[headers.Role_Name - 1] || '').trim().toUpperCase().replace(/[\s-]+/g, '_') === 'BACK_OFFICE';
  });
  if (roleExists) return;

  const now = new Date();
  const role = {
    ID: Utilities.getUuid(),
    Created_At: now,
    Updated_At: now,
    Role_Name: 'Back Office',
    Description: 'Production & QC, Inventory & Warehouse, and Purchase & Suppliers',
    Status: 'ACTIVE',
  };
  sheet.appendRow(Object.keys(headers).map(function (header) {
    return role[header] === undefined ? '' : role[header];
  }));
}

function getExpectedHeaders_(sheetName) {
  if (sheetName === 'Audit_Logs') return COMMON_COLUMNS.concat(DATA_SCHEMAS[sheetName]);
  return COMMON_COLUMNS.concat(DATA_SCHEMAS[sheetName]);
}

function ensureHeaders_(sheet, expectedHeaders) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
    return expectedHeaders.slice();
  }

  const lastColumn = Math.max(sheet.getLastColumn(), 1);
  const existing = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function (value) {
    return String(value || '').trim();
  });
  const missing = expectedHeaders.filter(function (header) {
    return existing.indexOf(header) === -1;
  });
  if (missing.length) {
    sheet.getRange(1, lastColumn + 1, 1, missing.length).setValues([missing]);
  }
  return existing.concat(missing);
}

function getSpreadsheet_() {
  if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && REQUEST_MEMO_.spreadsheet) {
    return REQUEST_MEMO_.spreadsheet;
  }
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('MASTER_SPREADSHEET_ID');
  if (!spreadsheetId) throw new Error('Run setupMasterSpreadsheet() before using the database.');
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_) {
    REQUEST_MEMO_.spreadsheet = spreadsheet;
  }
  return spreadsheet;
}

function validateProductionBundleRecord_(record) {
  const quantity = Number(record.Quantity);
  if (!isFinite(quantity) || quantity <= 0) {
    throw new Error('Bundle Quantity must be greater than zero.');
  }
  const completed = record.Completed_Qty !== undefined && record.Completed_Qty !== '' ? Number(record.Completed_Qty) : 0;
  const rejected = record.Rejected_Qty !== undefined && record.Rejected_Qty !== '' ? Number(record.Rejected_Qty) : 0;
  if (!isFinite(completed) || completed < 0) throw new Error('Completed_Qty cannot be negative.');
  if (!isFinite(rejected) || rejected < 0) throw new Error('Rejected_Qty cannot be negative.');
  if (completed + rejected > quantity) {
    throw new Error('Completed_Qty plus Rejected_Qty cannot exceed the bundle Quantity.');
  }
}

function validateMachineMaintenanceRecord_(record) {
  validateCalendarDate_(record.Issue_Date, 'Issue_Date');
  if (record.Resolved_Date !== undefined && String(record.Resolved_Date).trim() !== '') {
    validateCalendarDate_(record.Resolved_Date, 'Resolved_Date');
  }
  if (record.Downtime_Minutes !== undefined && String(record.Downtime_Minutes).trim() !== '') {
    const minutes = Number(record.Downtime_Minutes);
    if (!isFinite(minutes) || minutes < 0) throw new Error('Downtime_Minutes cannot be negative.');
  }
  if (record.Cost_Amount !== undefined && String(record.Cost_Amount).trim() !== '') {
    const cost = Number(record.Cost_Amount);
    if (!isFinite(cost) || cost < 0) throw new Error('Cost_Amount cannot be negative.');
  }
}

function validatePieceRateRecord_(record) {
  const rate = Number(record.Rate_Per_Piece);
  if (!isFinite(rate) || rate < 0) {
    throw new Error('Rate_Per_Piece must be zero or greater.');
  }
  if (record.Effective_From !== undefined && String(record.Effective_From).trim() !== '') {
    validateCalendarDate_(record.Effective_From, 'Effective_From');
  }
}

function validatePurchaseReturnRecord_(record) {
  const quantity = Number(record.Quantity);
  if (!isFinite(quantity) || quantity <= 0) {
    throw new Error('Purchase return Quantity must be greater than zero.');
  }
  validateCalendarDate_(record.Return_Date, 'Return_Date');
  if (record.Amount !== undefined && String(record.Amount).trim() !== '') {
    const amount = Number(record.Amount);
    if (!isFinite(amount) || amount < 0) throw new Error('Purchase return Amount cannot be negative.');
  }
}

function generateBundleCode_(recordId) {
  const compactId = String(recordId).replace(/[^a-z0-9]/gi, '').toUpperCase();
  return 'BND-' + compactId.substring(0, 10);
}

function resolvePieceRateForEntry_(productId, operation, entryDate) {
  if (typeof getSpreadsheet_ !== 'function') return null;
  let spreadsheet;
  try {
    spreadsheet = getSpreadsheet_();
  } catch (error) {
    return null;
  }
  const sheet = spreadsheet && typeof spreadsheet.getSheetByName === 'function'
    ? spreadsheet.getSheetByName('Piece_Rates')
    : null;
  if (!sheet || sheet.getLastRow() < 2) return null;
  const headers = getHeaderMap_(sheet);
  if (!headers.Product_ID || !headers.Rate_Per_Piece || !headers.Status) return null;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const targetOp = String(operation || '').trim().toLowerCase();
  const targetDate = String(entryDate || '').substring(0, 10);
  let best = null;
  rows.forEach(function (row) {
    if (String(row[headers.Status - 1] || '').toUpperCase() !== 'ACTIVE') return;
    if (String(row[headers.Product_ID - 1] || '') !== String(productId || '')) return;
    const op = headers.Operation ? String(row[headers.Operation - 1] || '').trim().toLowerCase() : '';
    if (op && op !== targetOp) return;
    const effective = headers.Effective_From ? row[headers.Effective_From - 1] : '';
    const effectiveKey = effective instanceof Date && !isNaN(effective.getTime())
      ? effective.toISOString().substring(0, 10)
      : String(effective || '').substring(0, 10);
    if (effectiveKey && targetDate && effectiveKey > targetDate) return;
    const rate = Number(row[headers.Rate_Per_Piece - 1]);
    if (!isFinite(rate) || rate < 0) return;
    const score = (op === targetOp && targetOp ? 2 : 0) + (effectiveKey ? 1 : 0);
    if (!best || score > best.score || (score === best.score && effectiveKey > best.effectiveKey)) {
      best = { rate: rate, score: score, effectiveKey: effectiveKey };
    }
  });
  return best ? best.rate : null;
}

function validateProductionEntryRecord_(record) {
  const startTime = String(record.Start_Time || '');
  const endTime = String(record.End_Time || '');
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime)) {
    throw new Error('Start_Time must be a valid time in HH:MM format.');
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime)) {
    throw new Error('End_Time must be a valid time in HH:MM format.');
  }
  if (endTime <= startTime) {
    throw new Error('End_Time must be later than Start_Time.');
  }
  const quantity = Number(record.Quantity);
  if (!isFinite(quantity) || quantity <= 0) {
    throw new Error('Quantity must be greater than zero for a production entry.');
  }
  validateCalendarDate_(record.Entry_Date, 'Entry_Date');
}

function validateCuttingEntryRecord_(record) {
  const quantity = Number(record.Quantity);
  if (!isFinite(quantity) || quantity <= 0) {
    throw new Error('Quantity must be greater than zero for a cutting entry.');
  }
  if (['pcs', 'sets', 'm', 'yd', 'kg'].indexOf(String(record.Unit || '').trim()) === -1) {
    throw new Error('Unit must be one of: pcs, sets, m, yd, kg.');
  }
  validateCalendarDate_(record.Entry_Date, 'Entry_Date');
}

function getDataSheet_(sheetName) {
  if (!DATA_SCHEMAS[sheetName]) throw new Error('Unknown ERP database tab: ' + sheetName);
  const sheet = getSpreadsheet_().getSheetByName(sheetName);
  if (!sheet) throw new Error('Database tab ' + sheetName + ' is missing. Run setupDatabaseSheets().');
  return sheet;
}

function getHeaderMap_(sheet) {
  if (sheet.getLastColumn() === 0) return {};
  const canMemo = typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && typeof sheet.getName === 'function';
  const sheetName = canMemo ? sheet.getName() : '';
  if (canMemo && sheetName && REQUEST_MEMO_.headerMaps[sheetName]) {
    return REQUEST_MEMO_.headerMaps[sheetName];
  }
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const map = {};
  headers.forEach(function (header, index) {
    if (header) map[String(header)] = index + 1;
  });
  if (canMemo && sheetName) REQUEST_MEMO_.headerMaps[sheetName] = map;
  return map;
}

function findRowById_(sheet, recordId) {
  const headers = getHeaderMap_(sheet);
  if (!headers.ID || sheet.getLastRow() < 2) return 0;
  const matches = sheet.getRange(2, headers.ID, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(recordId))
    .matchEntireCell(true)
    .findNext();
  return matches ? matches.getRow() : 0;
}

function deleteRecord(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Provide sheetName and record ID to delete.');
  }
  const sheetName = normalizeModuleName_(payload.sheetName);
  const recordId = String(payload.recordId || '').trim();
  if (!recordId) throw new Error('Record ID is required.');

  const protectedSheets = [
    'Users', 'Roles', 'Permissions', 'Audit_Logs', 'Approvals',
    'Inventory', 'Inventory_Transactions', 'Product_Images', 'File_Metadata',
  ];
  if (protectedSheets.indexOf(sheetName) !== -1) {
    throw new Error(sheetName + ' records cannot be deleted directly.');
  }
  if (APPEND_ONLY_SHEETS.indexOf(sheetName) !== -1) {
    throw new Error(sheetName + ' is append-only.');
  }

  const identity = requireModuleAccess_(sheetName, 'update');
  const sheet = getDataSheet_(sheetName);
  const headers = getHeaderMap_(sheet);
  const row = findRowById_(sheet, recordId);
  if (!row) throw new Error('Record ID does not exist.');
  const before = getRowObject_(sheet, row, headers);

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    sheet.deleteRow(row);
    bumpDataRevision_(sheetName);
    appendAuditLog_(identity.email, 'DELETE', sheetName, recordId, before, null);
    return { id: recordId, sheetName: sheetName, action: 'DELETE' };
  } finally {
    lock.releaseLock();
  }
}

function saveRecord(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Provide a record object containing sheetName and record fields.');
  }
  const sheetName = normalizeModuleName_(payload.sheetName);
  if (sheetName === 'Product_Images' || sheetName === 'Inventory' || sheetName === 'Inventory_Transactions' || sheetName === 'Audit_Logs') {
    throw new Error(sheetName + ' is managed through its dedicated backend workflow.');
  }
  if (sheetName === 'Sales_Targets') requireAdmin_();
  if (sheetName === 'Approvals') {
    if (payload.record && payload.record.ID) throw new Error('Approval history is append-only.');
  }
  const record = payload.record;
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('A record object is required.');
  }
  if (sheetName === 'Users' && !record.ID) {
    throw new Error('Create ERP users through the secure user-provisioning workflow.');
  }
  ['Products', 'Product_Variants', 'Raw_Materials'].forEach(function (inventoryModule) {
    if (sheetName === inventoryModule && Object.prototype.hasOwnProperty.call(record, 'Stock_Qty')) {
      throw new Error('Stock_Qty is managed by the centralized inventory ledger.');
    }
  });
  const operation = record.ID ? 'update' : 'create';
  const identity = requireModuleAccess_(sheetName, operation);

  const sheet = getDataSheet_(sheetName);
  let headers = getHeaderMap_(sheet);
  const schemaFields = (typeof DATA_SCHEMAS !== 'undefined' && DATA_SCHEMAS[sheetName] ? DATA_SCHEMAS[sheetName] : []).slice();
  const hasMissingSchemaColumn = Object.keys(record).some(function (field) {
    return !headers[field] && schemaFields.indexOf(field) !== -1;
  });
  if (hasMissingSchemaColumn) {
    const schemaLock = LockService.getScriptLock();
    schemaLock.waitLock(30000);
    try {
      if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_) delete REQUEST_MEMO_.headerMaps[sheetName];
      headers = getHeaderMap_(sheet);
      const stillMissing = Object.keys(record).some(function (field) {
        return !headers[field] && schemaFields.indexOf(field) !== -1;
      });
      if (stillMissing) {
        ensureHeaders_(sheet, getExpectedHeaders_(sheetName));
        if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_) delete REQUEST_MEMO_.headerMaps[sheetName];
        headers = getHeaderMap_(sheet);
      }
    } finally {
      schemaLock.releaseLock();
    }
  }
  const id = record.ID ? String(record.ID) : Utilities.getUuid();
  const isUpdate = Boolean(record.ID);
  const existingRow = isUpdate ? findRowById_(sheet, id) : 0;
  if (isUpdate && !existingRow) throw new Error('Record ID does not exist; omit ID to create a record.');
  if (existingRow && APPEND_ONLY_SHEETS.indexOf(sheetName) !== -1) {
    throw new Error(sheetName + ' is append-only.');
  }
  const existingRecord = existingRow ? getRowObject_(sheet, existingRow, headers) : null;
  const existingValueOf = function (field) {
    return existingRecord ? existingRecord[field] : undefined;
  };
  const allowedFields = Object.keys(headers);
  const protectedFields = ['Created_At', 'Updated_At', 'Employee_ID', 'Unit_Cost_Price'];
  Object.keys(record).forEach(function (field) {
    if (allowedFields.indexOf(field) === -1) throw new Error('Unknown field ' + field + ' for ' + sheetName + '.');
    if (protectedFields.indexOf(field) !== -1) throw new Error(field + ' is managed by the server.');
    if (field === 'ID' && String(record.ID) !== id) throw new Error('ID cannot be changed.');
  });

  const cleanRecord = {};
  Object.keys(record).forEach(function (field) {
    cleanRecord[field] = normalizeCellValue_(record[field], field);
  });
  if (sheetName === 'Products' && !record.ID && !String(cleanRecord.SKU || '').trim()) {
    cleanRecord.SKU = generateProductSku_(id);
  }
  if (sheetName === 'Production_Bundles' && !record.ID && !String(cleanRecord.Bundle_Code || '').trim()) {
    cleanRecord.Bundle_Code = generateBundleCode_(id);
  }
  if (sheetName === 'Production_Bundles' && !String(cleanRecord.QR_Payload || '').trim() && (cleanRecord.Bundle_Code || existingRow)) {
    const bundleCode = cleanRecord.Bundle_Code || existingValueOf('Bundle_Code');
    if (bundleCode && headers.QR_Payload) cleanRecord.QR_Payload = 'MLX-BUNDLE:' + String(bundleCode).trim();
  }
  if (sheetName === 'Products') {
    const currentCost = existingRow ? existingValueOf('Cost_Price') : undefined;
    const costValue = cleanRecord.Cost_Price !== undefined ? cleanRecord.Cost_Price : currentCost;
    const hasCost = costValue !== undefined && costValue !== null && String(costValue).trim() !== '';
    const costPrice = hasCost ? Number(costValue) : null;
    if (hasCost && (!isFinite(costPrice) || costPrice <= 0)) {
      throw new Error('Cost_Price must be greater than zero when provided.');
    }
  }
  if (sheetName === 'Expenses') {
    const currentAmount = existingRow ? existingValueOf('Amount') : undefined;
    const amount = Number(cleanRecord.Amount !== undefined ? cleanRecord.Amount : currentAmount);
    if (!isFinite(amount) || amount <= 0) throw new Error('Expense Amount must be greater than zero.');
    const expenseDate = cleanRecord.Expense_Date !== undefined
      ? cleanRecord.Expense_Date
      : existingValueOf('Expense_Date');
    validateCalendarDate_(expenseDate, 'Expense_Date');
  }
  REQUIRED_FIELDS[sheetName] && REQUIRED_FIELDS[sheetName].forEach(function (field) {
    const value = existingRow ? existingValueOf(field) : undefined;
    const nextValue = cleanRecord[field] !== undefined ? cleanRecord[field] : value;
    if (sheetName === 'Production_Entries' && existingRow
      && ['Operator_Name', 'Start_Time', 'End_Time', 'Entry_Date'].indexOf(field) !== -1
      && !String(nextValue || '').trim()) {
      return;
    }
    if (nextValue === undefined || nextValue === null || String(nextValue).trim() === '') {
      throw new Error(field + ' is required for ' + sheetName + '.');
    }
  });
  if (sheetName === 'Production_Entries') {
    const entry = Object.assign({}, existingRecord || {}, cleanRecord);
    const isLegacyEntry = existingRow && ['Operator_Name', 'Start_Time', 'End_Time', 'Entry_Date']
      .every(function (field) { return !String(entry[field] || '').trim(); });
    if (!isLegacyEntry) validateProductionEntryRecord_(entry);
    if (headers.Piece_Rate_Applied && headers.Earned_Amount) {
      const explicitRate = cleanRecord.Piece_Rate_Applied !== undefined && cleanRecord.Piece_Rate_Applied !== '';
      const appliedRate = explicitRate
        ? Number(cleanRecord.Piece_Rate_Applied)
        : resolvePieceRateForEntry_(entry.Product_ID, entry.Operation, entry.Entry_Date);
      if (appliedRate !== null && isFinite(appliedRate) && appliedRate >= 0) {
        cleanRecord.Piece_Rate_Applied = appliedRate;
        const qty = Number(entry.Quantity) || 0;
        cleanRecord.Earned_Amount = Math.round(qty * appliedRate * 100) / 100;
      }
    }
  }
  if (sheetName === 'Cutting_Entries') {
    const entry = Object.assign({}, existingRecord || {}, cleanRecord);
    validateCuttingEntryRecord_(entry);
  }
  if (sheetName === 'Production_Bundles') {
    const bundle = Object.assign({}, existingRecord || {}, cleanRecord);
    validateProductionBundleRecord_(bundle);
    if (headers.Pending_Qty) {
      const bQty = Number(bundle.Quantity) || 0;
      const bDone = Number(bundle.Completed_Qty) || 0;
      const bRej = Number(bundle.Rejected_Qty) || 0;
      cleanRecord.Pending_Qty = Math.max(0, bQty - bDone - bRej);
    }
  }
  if (sheetName === 'Machine_Maintenance') {
    const maintenance = Object.assign({}, existingRecord || {}, cleanRecord);
    validateMachineMaintenanceRecord_(maintenance);
  }
  if (sheetName === 'Piece_Rates') {
    const pieceRate = Object.assign({}, existingRecord || {}, cleanRecord);
    validatePieceRateRecord_(pieceRate);
  }
  if (sheetName === 'Purchase_Returns') {
    const purchaseReturn = Object.assign({}, existingRecord || {}, cleanRecord);
    validatePurchaseReturnRecord_(purchaseReturn);
  }
  if (sheetName === 'Dispatch' && headers.Pending_Qty) {
    const dispatchRec = Object.assign({}, existingRecord || {}, cleanRecord);
    const orderQty = dispatchRec.Order_Qty !== undefined && dispatchRec.Order_Qty !== '' ? Number(dispatchRec.Order_Qty) : null;
    const dispatchedQty = dispatchRec.Dispatched_Qty !== undefined && dispatchRec.Dispatched_Qty !== '' ? Number(dispatchRec.Dispatched_Qty) : 0;
    if (orderQty !== null && isFinite(orderQty) && orderQty >= 0 && isFinite(dispatchedQty) && dispatchedQty >= 0) {
      if (dispatchedQty > orderQty) throw new Error('Dispatched_Qty cannot exceed Order_Qty.');
      cleanRecord.Pending_Qty = Math.max(0, orderQty - dispatchedQty);
    }
  }
  if (sheetName === 'Sales_Order_Items') {
    prepareSalesOrderItemRecord_(cleanRecord, existingRow, sheet, headers, existingRecord);
  }
  if (ORDER_SHEETS.concat(['B2B_Orders']).indexOf(sheetName) !== -1) {
    const orderDate = cleanRecord.Order_Date !== undefined
      ? cleanRecord.Order_Date
      : existingValueOf('Order_Date');
    validateSalesOrderDate_(orderDate);
  }
  if (sheetName === 'Sales_Targets') {
    const targetRecord = {};
    ['Target_Email', 'Target_Month', 'Target_Order_Count'].forEach(function (field) {
      targetRecord[field] = cleanRecord[field] !== undefined
        ? cleanRecord[field]
        : existingValueOf(field);
    });
    const validatedTarget = validateSalesTargetRecord_(targetRecord);
    Object.keys(validatedTarget).forEach(function (field) { cleanRecord[field] = validatedTarget[field]; });
  }

  const isSalesActor = String(identity.role || '').toUpperCase().replace(/[\s-]+/g, '_').indexOf('SALES') === 0;
  if (isSalesActor && sheetName === 'Leads') {
    const salesActorId = String(getEmployeeId_(identity.email) || '');
    const hasEmployeeRecord = salesActorId && salesActorId.indexOf('@') === -1;
    const requestedAssignee = cleanRecord.Assigned_Employee_ID !== undefined ? String(cleanRecord.Assigned_Employee_ID || '').trim() : '';
    if (!isUpdate) {
      if (requestedAssignee && (!hasEmployeeRecord || requestedAssignee !== salesActorId)) {
        throw new Error('Only an administrator can assign leads to another employee.');
      }
      if (hasEmployeeRecord) cleanRecord.Assigned_Employee_ID = salesActorId;
      else delete cleanRecord.Assigned_Employee_ID;
    } else if (existingRecord) {
      const currentAssignee = String(existingRecord.Assigned_Employee_ID || '').trim();
      if (currentAssignee && hasEmployeeRecord && currentAssignee !== salesActorId) {
        throw new Error('You can only follow up on leads assigned to you.');
      }
      if (requestedAssignee && requestedAssignee !== currentAssignee && (!hasEmployeeRecord || requestedAssignee !== salesActorId)) {
        throw new Error('Only an administrator can assign or reassign leads to another employee.');
      }
    }
  }
  if (sheetName === 'Leads') {
    const mergedLead = Object.assign({}, existingRecord || {}, cleanRecord);
    const leadStatus = String(mergedLead.Status || '').trim().toUpperCase();
    const followupAt = String(mergedLead.Next_Followup_At || '').trim();
    if (leadStatus === 'NEXT_FOLLOWUP' && !followupAt) {
      throw new Error('Select a Next Follow-up date and time when Status is Next Follow-up.');
    }
    if (followupAt && isNaN(new Date(followupAt).getTime())) {
      throw new Error('Next_Followup_At must be a valid date and time.');
    }
    if ((leadStatus === 'WON' || leadStatus === 'LOST') && headers.Next_Followup_At) {
      cleanRecord.Next_Followup_At = '';
    }
  }

  if (sheetName === 'Customers') {
    const mergedCustomer = Object.assign({}, existingRecord || {}, cleanRecord);
    const custStatus = String(mergedCustomer.Customer_Status || '').trim().toUpperCase();
    const custFollowupAt = String(mergedCustomer.Next_Followup_At || '').trim();
    if (custStatus === 'NEXT_FOLLOWUP' && !custFollowupAt) {
      throw new Error('Select a Next Follow-up date and time when Customer Status is Next Follow-up.');
    }
    if (custFollowupAt && isNaN(new Date(custFollowupAt).getTime())) {
      throw new Error('Next_Followup_At must be a valid date and time.');
    }
    if (custStatus === 'INACTIVE' && headers.Next_Followup_At) {
      cleanRecord.Next_Followup_At = '';
    }
  }

  validateRelatedIds_(sheetName, cleanRecord);

  const expectedUpdatedAt = payload.expectedUpdatedAt ? String(payload.expectedUpdatedAt) : '';
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let savedRow = 0;
  let rowBeforeWrite = null;
  try {
    const currentRow = isUpdate ? findRowById_(sheet, id) : 0;
    if (isUpdate && !currentRow) throw new Error('Record ID no longer exists.');
    const previous = currentRow ? getRowObject_(sheet, currentRow, headers) : {};
    if (currentRow && expectedUpdatedAt && previous.Updated_At) {
      const storedUpdatedAt = previous.Updated_At instanceof Date
        ? previous.Updated_At.toISOString()
        : String(previous.Updated_At);
      if (storedUpdatedAt && storedUpdatedAt !== expectedUpdatedAt) {
        throw new Error('This record was updated by someone else. Refresh and review the latest values before saving.');
      }
    }
    validateUniqueFields_(sheet, sheetName, cleanRecord, id, headers);
    if (sheetName === 'Sales_Targets') validateUniqueSalesTarget_(sheet, cleanRecord, id, headers);
    const now = new Date();
    const actorEmployeeId = getEmployeeId_(identity.email);
    const output = {};
    Object.keys(headers).forEach(function (header) {
      if (header === 'ID') output[header] = id;
      else if (header === 'Created_At') output[header] = previous.Created_At || now;
      else if (header === 'Updated_At') output[header] = now;
      else if (header === 'Employee_ID') {
        const orderModules = ORDER_SHEETS;
        output[header] = currentRow && orderModules.indexOf(sheetName) !== -1
          ? (previous.Employee_ID || actorEmployeeId)
          : actorEmployeeId;
      }
      else if (cleanRecord[header] !== undefined) output[header] = cleanRecord[header];
      else output[header] = previous[header] === undefined ? '' : previous[header];
    });
    const rowValues = Object.keys(headers).map(function (header) {
      return output[header];
    });
    if (currentRow) {
      rowBeforeWrite = previous;
      sheet.getRange(currentRow, 1, 1, rowValues.length).setValues([rowValues]);
      savedRow = currentRow;
    } else {
      sheet.appendRow(rowValues);
      savedRow = sheet.getLastRow();
    }
    const action = currentRow ? 'UPDATE' : 'CREATE';
    bumpDataRevision_(sheetName);
    appendAuditLog_(identity.email, action, sheetName, id, currentRow ? previous : null, output);
    if (sheetName === 'Leads' && String(output.Status || '').trim().toUpperCase() === 'NEXT_FOLLOWUP' && output.Next_Followup_At) {
      try {
        const notifSheet = getSpreadsheet_().getSheetByName('Notifications');
        if (notifSheet) {
          const notifHeaders = getHeaderMap_(notifSheet);
          const nowNotif = new Date();
          const notifObj = {
            ID: Utilities.getUuid(),
            Created_At: nowNotif,
            Updated_At: nowNotif,
            Employee_ID: actorEmployeeId,
            Recipient_Email: identity.email,
            Title: 'Lead Follow-up: ' + String(output.Lead_Name || id),
            Message: 'Follow-up scheduled for ' + String(output.Next_Followup_At)
              + (output.Phone ? ' | Phone: ' + String(output.Phone) : '')
              + (output.Followup_Notes ? ' | Note: ' + String(output.Followup_Notes) : ''),
            Entity_Module: 'Leads',
            Entity_ID: id,
            Read_Status: 'UNREAD',
          };
          const notifRow = Object.keys(notifHeaders).map(function (header) {
            return notifObj[header] !== undefined ? notifObj[header] : '';
          });
          notifSheet.appendRow(notifRow);
          if (typeof bumpDataRevision_ === 'function') bumpDataRevision_('Notifications');
        }
      } catch (_ignoredNotif) { /* Do not block lead save if Notifications tab is unavailable */ }
    }
    if (sheetName === 'Leads') {
      const fromMantis = String(output.source || output.Sync_Source || '').toLowerCase() === 'mantisai';
      if (!fromMantis) {
        try {
          const mantisKey = PropertiesService.getScriptProperties().getProperty('MANTIS_API_KEY') || '';
          const headersObj = mantisKey ? { 'Authorization': 'Bearer ' + mantisKey, 'x-api-key': mantisKey } : {};
          const mantisPayload = Object.assign({}, output, {
            category: output.category || output.business_type || output.notes || 'B2B Lead',
          });
          UrlFetchApp.fetch('https://app.mantisai.in/api/public/crm/ingest', {
            method: 'post',
            contentType: 'application/json',
            headers: headersObj,
            payload: JSON.stringify(mantisPayload),
            muteHttpExceptions: true,
          });
        } catch (_mantisErr) { /* non-blocking */ }
      }
    }
    return { id: id, sheetName: sheetName, action: action, record: serializeRecord_(output) };
  } catch (error) {
    if (savedRow) {
      if (rowBeforeWrite) {
        const previousValues = Object.keys(headers).map(function (header) {
          return rowBeforeWrite[header] === undefined ? '' : rowBeforeWrite[header];
        });
        sheet.getRange(savedRow, 1, 1, previousValues.length).setValues([previousValues]);
      } else {
        sheet.deleteRow(savedRow);
      }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function generateProductSku_(recordId) {
  const compactId = String(recordId).replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (compactId.length < 16) throw new Error('Could not generate an ERP product SKU.');
  return 'MLX-' + compactId.substring(0, 16);
}

function generateCustomerCode_(recordId) {
  const compactId = String(recordId).replace(/[^a-z0-9]/gi, '').toUpperCase();
  return 'CUST-' + compactId.substring(0, 8);
}

function convertLeadToCustomer(leadId) {
  const cleanLeadId = String(leadId || '').trim();
  if (!cleanLeadId) throw new Error('Lead ID is required to convert a lead to a customer.');
  const identity = requireModuleAccess_('Leads', 'update');
  requireModuleAccess_('Customers', 'create');

  const leadSheet = getDataSheet_('Leads');
  const customerSheet = getDataSheet_('Customers');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureHeaders_(leadSheet, getExpectedHeaders_('Leads'));
    ensureHeaders_(customerSheet, getExpectedHeaders_('Customers'));
    if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_) {
      delete REQUEST_MEMO_.headerMaps.Leads;
      delete REQUEST_MEMO_.headerMaps.Customers;
    }
    const leadHeaders = getHeaderMap_(leadSheet);
    const customerHeaders = getHeaderMap_(customerSheet);

    const leadRowNum = findRowById_(leadSheet, cleanLeadId);
    if (!leadRowNum) throw new Error('Lead record was not found.');
    const lead = getRowObject_(leadSheet, leadRowNum, leadHeaders);

    const isSalesActor = String(identity.role || '').toUpperCase().replace(/[\s-]+/g, '_').indexOf('SALES') === 0;
    const actorEmployeeId = String(getEmployeeId_(identity.email) || '');
    const hasEmployeeRecord = actorEmployeeId && actorEmployeeId.indexOf('@') === -1;
    const assignedId = String(lead.Assigned_Employee_ID || '').trim();
    if (isSalesActor && assignedId && hasEmployeeRecord && assignedId !== actorEmployeeId) {
      throw new Error('You can only convert leads assigned to you.');
    }

    // Duplicate check: existing customer linked by Lead_ID or matching Email/Phone
    const existingCustomers = customerSheet.getLastRow() > 1
      ? customerSheet.getRange(2, 1, customerSheet.getLastRow() - 1, customerSheet.getLastColumn()).getValues()
      : [];
    const leadEmail = String(lead.Email || '').trim().toLowerCase();
    const leadPhone = String(lead.Phone || '').trim();
    for (let i = 0; i < existingCustomers.length; i += 1) {
      const row = existingCustomers[i];
      const existingLeadId = customerHeaders.Lead_ID ? String(row[customerHeaders.Lead_ID - 1] || '').trim() : '';
      const existingEmail = customerHeaders.Email ? String(row[customerHeaders.Email - 1] || '').trim().toLowerCase() : '';
      const existingPhone = customerHeaders.Phone ? String(row[customerHeaders.Phone - 1] || '').trim() : '';
      if (existingLeadId === cleanLeadId) {
        return {
          alreadyConverted: true,
          customerId: String(row[customerHeaders.ID - 1] || ''),
          customerName: String(row[customerHeaders.Customer_Name - 1] || ''),
          leadId: cleanLeadId,
        };
      }
      if ((leadEmail && existingEmail === leadEmail) || (leadPhone && existingPhone === leadPhone)) {
        throw new Error('A customer with the same email or phone already exists. Open Customers to manage follow-ups there.');
      }
    }

    const now = new Date();
    const customerId = Utilities.getUuid();
    const customerObj = {
      ID: customerId,
      Created_At: now,
      Updated_At: now,
      Employee_ID: actorEmployeeId,
      Customer_Code: generateCustomerCode_(customerId),
      Customer_Name: String(lead.Lead_Name || 'Customer'),
      Email: String(lead.Email || ''),
      Phone: leadPhone,
      Address: '',
      Customer_Type: isSalesActor ? 'B2B' : 'REGULAR',
      GSTIN: '',
      Lead_ID: cleanLeadId,
      Customer_Status: 'ACTIVE',
      Next_Followup_At: '',
      Followup_Notes: String(lead.Followup_Notes || ''),
    };
    const customerRowValues = Object.keys(customerHeaders).map(function (header) {
      return customerObj[header] !== undefined ? customerObj[header] : '';
    });
    customerSheet.appendRow(customerRowValues);

    // Mark original lead as WON and clear its pending reminder so follow-ups move to Customers
    const updatedLead = Object.assign({}, lead, {
      Updated_At: now,
      Status: 'WON',
      Next_Followup_At: '',
    });
    const leadRowValues = Object.keys(leadHeaders).map(function (header) {
      return updatedLead[header] !== undefined ? updatedLead[header] : '';
    });
    leadSheet.getRange(leadRowNum, 1, 1, leadRowValues.length).setValues([leadRowValues]);

    bumpDataRevision_('Customers');
    bumpDataRevision_('Leads');
    appendAuditLog_(identity.email, 'CREATE', 'Customers', customerId, null, customerObj);
    appendAuditLog_(identity.email, 'UPDATE', 'Leads', cleanLeadId, lead, updatedLead);

    return {
      alreadyConverted: false,
      customerId: customerId,
      customerCode: customerObj.Customer_Code,
      customerName: customerObj.Customer_Name,
      leadId: cleanLeadId,
    };
  } finally {
    lock.releaseLock();
  }
}

function prepareSalesOrderItemRecord_(record, existingRow, sheet, headers, existingRecord) {
  const previous = existingRecord || (existingRow ? getRowObject_(sheet, existingRow, headers) : {});
  function valueOf(field) {
    return record[field] !== undefined ? record[field] : previous[field];
  }

  const orderModule = String(valueOf('Order_Module') || '');
  const orderId = String(valueOf('Order_ID') || '');
  const productId = String(valueOf('Product_ID') || '');
  if (ORDER_SHEETS.indexOf(orderModule) === -1) {
    throw new Error('Order_Module is not a supported sales order module.');
  }
  requireModuleAccess_(orderModule, 'read');
  if (!findRowById_(getDataSheet_(orderModule), orderId)) {
    throw new Error('Order_ID does not exist in ' + orderModule + '.');
  }
  if (existingRow && (
    (record.Order_Module !== undefined && String(record.Order_Module) !== String(previous.Order_Module))
    || (record.Order_ID !== undefined && String(record.Order_ID) !== String(previous.Order_ID))
    || (record.Product_ID !== undefined && String(record.Product_ID) !== String(previous.Product_ID))
  )) {
    throw new Error('Order and product links cannot be changed after an order item is created.');
  }

  const productSheet = getDataSheet_('Products');
  const productRow = findRowById_(productSheet, productId);
  if (!productRow) throw new Error('Product_ID does not exist in Products.');
  if (!existingRow) {
    const productHeaders = getHeaderMap_(productSheet);
    const unitCost = Number(getCurrentRecordValue_(productSheet, productRow, productHeaders.Cost_Price));
    if (!isFinite(unitCost) || unitCost <= 0) {
      throw new Error('Add a positive Cost_Price to the product before recording this order item.');
    }
    record.Unit_Cost_Price = unitCost;
  } else {
    record.Unit_Cost_Price = previous.Unit_Cost_Price;
  }

  const quantity = Number(valueOf('Quantity'));
  const unitSalePrice = Number(valueOf('Unit_Sale_Price'));
  if (!isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.');
  if (!isFinite(unitSalePrice) || unitSalePrice < 0) throw new Error('Unit_Sale_Price cannot be negative.');
  const discount = Number(valueOf('Discount_Amount') || 0);
  const refund = Number(valueOf('Refund_Amount') || 0);
  const tax = Number(valueOf('Tax_Amount') || 0);
  ['Discount_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee', 'Refund_Amount'].forEach(function (field) {
    const amount = Number(valueOf(field) || 0);
    if (!isFinite(amount) || amount < 0) throw new Error(field + ' cannot be negative.');
  });
  if (discount + refund + tax > quantity * unitSalePrice) {
    throw new Error('Discount_Amount, Refund_Amount, and Tax_Amount cannot exceed the order item sale amount.');
  }
}

function validateSalesTargetRecord_(record) {
  const email = String(record.Target_Email || '').trim().toLowerCase();
  const month = String(record.Target_Month || '').trim();
  const targetCount = Number(record.Target_Order_Count);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Target_Email must be a valid email address.');
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Target_Month must use YYYY-MM format.');
  }
  if (!isFinite(targetCount) || targetCount < 1 || Math.floor(targetCount) !== targetCount) {
    throw new Error('Target_Order_Count must be a positive whole number.');
  }
  const targetProfile = getRoleProfile_(email);
  if (!isSalesTargetRole_(targetProfile.role)) {
    throw new Error('Monthly sales targets can only be assigned to Sales or E-commerce Executive users.');
  }
  return {
    Target_Email: email,
    Target_Month: month,
    Target_Order_Count: targetCount,
  };
}

function validateSalesOrderDate_(value) {
  validateCalendarDate_(value, 'Order_Date');
}

function validateCalendarDate_(value, fieldName) {
  if (value instanceof Date && !isNaN(value.getTime())) return;
  const dateText = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(dateText);
  if (!match) throw new Error(fieldName + ' must be a valid calendar date.');
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCFullYear() !== Number(match[1])
    || date.getUTCMonth() !== Number(match[2]) - 1
    || date.getUTCDate() !== Number(match[3])) {
    throw new Error(fieldName + ' must be a valid calendar date.');
  }
}

function validateUniqueSalesTarget_(sheet, record, recordId, headers) {
  if (sheet.getLastRow() < 2) return;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const duplicates = rows.some(function (row) {
    return String(row[headers.ID - 1]) !== String(recordId)
      && String(row[headers.Target_Email - 1]).trim().toLowerCase() === record.Target_Email
      && String(row[headers.Target_Month - 1]).trim() === record.Target_Month;
  });
  if (duplicates) throw new Error('A monthly target already exists for this user and month.');
}

function normalizeCellValue_(value, fieldName) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    if (isNaN(value.getTime())) throw new Error(fieldName + ' must be a valid date.');
    return value;
  }
  if (typeof value === 'string') {
    if (value.length > 50000) throw new Error(fieldName + ' exceeds the maximum text length.');
    return value.charAt(0) === '=' ? "'" + value : value;
  }
  if (typeof value === 'number') {
    if (!isFinite(value)) throw new Error(fieldName + ' must be a finite number.');
    return value;
  }
  if (typeof value === 'boolean') return value;
  throw new Error(fieldName + ' must be text, a number, a boolean, or a date.');
}

function validateUniqueFields_(sheet, sheetName, record, recordId, headers) {
  const uniqueFields = (UNIQUE_FIELDS[sheetName] || []).filter(function (field) {
    const value = record[field];
    return value !== undefined && value !== null && String(value).trim() !== '' && Boolean(headers[field]);
  });
  if (!uniqueFields.length) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const rowCount = lastRow - 1;
  // Batch read all columns ONCE when checking multiple unique fields
  if (uniqueFields.length > 1 && typeof sheet.getLastColumn === 'function') {
    const rows = sheet.getRange(2, 1, rowCount, sheet.getLastColumn()).getValues();
    const idCol = headers.ID - 1;
    uniqueFields.forEach(function (field) {
      const col = headers[field] - 1;
      const normalizedValue = String(record[field]).trim().toLowerCase();
      const duplicate = rows.some(function (row) {
        return String(row[col]).trim().toLowerCase() === normalizedValue
          && String(row[idCol]) !== String(recordId);
      });
      if (duplicate) throw new Error(field + ' must be unique in ' + sheetName + ': ' + record[field]);
    });
    return;
  }
  uniqueFields.forEach(function (field) {
    const value = record[field];
    const values = sheet.getRange(2, headers[field], rowCount, 1).getValues();
    const ids = sheet.getRange(2, headers.ID, rowCount, 1).getValues();
    const normalizedValue = String(value).trim().toLowerCase();
    const duplicate = values.some(function (row, index) {
      if (String(row[0]).trim().toLowerCase() !== normalizedValue) return false;
      return String(ids[index][0]) !== String(recordId);
    });
    if (duplicate) throw new Error(field + ' must be unique in ' + sheetName + ': ' + value);
  });
}

function getCurrentRecordValue_(sheet, row, column) {
  return column ? sheet.getRange(row, column).getValue() : undefined;
}

function getRowObject_(sheet, row, headers) {
  const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  const result = {};
  Object.keys(headers).forEach(function (header) {
    result[header] = values[headers[header] - 1];
  });
  return result;
}

function serializeRecord_(record) {
  const result = {};
  Object.keys(record).forEach(function (key) {
    result[key] = record[key] instanceof Date ? record[key].toISOString() : record[key];
  });
  return result;
}

function listRecords(sheetName, options) {
  const normalizedName = normalizeModuleName_(sheetName);
  requireModuleAccess_(normalizedName, 'read');
  const sheet = getDataSheet_(normalizedName);
  const headers = getHeaderMap_(sheet);
  const settings = options || {};
  const offset = Math.max(0, Number(settings.offset) || 0);
  const limit = Math.min(200, Math.max(1, Number(settings.limit) || 100));
  const filters = settings.filters || {};
  if (typeof filters !== 'object' || Array.isArray(filters)) {
    throw new Error('filters must be an object of exact field/value matches.');
  }
  Object.keys(filters).forEach(function (field) {
    if (!headers[field]) throw new Error('Unknown filter field ' + field + ' for ' + normalizedName + '.');
  });

  const cache = CacheService.getScriptCache();
  const revision = getDataRevision_(normalizedName);
  const cacheKey = getListCacheKey_(normalizedName, revision, filters, offset, limit);
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const lastRow = sheet.getLastRow();
  const totalRows = Math.max(0, lastRow - 1);
  let result;
  if (!Object.keys(filters).length) {
    const pageRows = offset < totalRows
      ? sheet.getRange(offset + 2, 1, Math.min(limit, totalRows - offset), sheet.getLastColumn()).getValues()
      : [];
    result = {
      records: pageRows.map(function (row) { return rowToRecord_(row, headers); }),
      offset: offset,
      limit: limit,
      total: totalRows,
    };
  } else {
    const canUseTextFinder = Object.keys(filters).every(function (field) {
      const value = filters[field];
      return (typeof value === 'string' && value.length > 0 && !/^\d{4}-\d{2}-\d{2}(T|$)/.test(value))
        || typeof value === 'number'
        || typeof value === 'boolean';
    });
    const matchingRows = lastRow < 2
      ? []
      : canUseTextFinder
        ? findMatchingRowNumbers_(sheet, headers, filters, lastRow)
        : scanMatchingRowNumbers_(sheet, headers, filters, lastRow);
    const pageIndexes = matchingRows.slice(offset, offset + limit);
    const pageRows = readRowsByIndexes_(sheet, pageIndexes, headers);
    result = {
      records: pageRows.map(function (row) { return rowToRecord_(row, headers); }),
      offset: offset,
      limit: limit,
      total: matchingRows.length,
    };
  }

  const serialized = JSON.stringify(result);
  if (Utilities.newBlob(serialized).getBytes().length <= 90000) cache.put(cacheKey, serialized, 180);
  return result;
}

function getListCacheKey_(sheetName, revision, filters, offset, limit) {
  const orderedFilters = {};
  Object.keys(filters).sort().forEach(function (field) {
    orderedFilters[field] = filters[field];
  });
  const query = JSON.stringify({ sheetName: sheetName, filters: orderedFilters, offset: offset, limit: limit });
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, query);
  const token = Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '');
  return 'erp-list:' + sheetName + ':' + revision + ':' + token;
}

function findMatchingRowNumbers_(sheet, headers, filters, lastRow) {
  let candidates = null;
  Object.keys(filters).forEach(function (field) {
    const matches = sheet.getRange(2, headers[field], lastRow - 1, 1)
      .createTextFinder(String(filters[field]))
      .matchEntireCell(true)
      .matchCase(true)
      .findAll()
      .map(function (range) { return range.getRow(); });
    if (candidates === null) {
      candidates = matches;
    } else {
      const matchSet = {};
      matches.forEach(function (row) { matchSet[row] = true; });
      candidates = candidates.filter(function (row) { return matchSet[row]; });
    }
  });
  return (candidates || []).sort(function (first, second) { return first - second; });
}

function scanMatchingRowNumbers_(sheet, headers, filters, lastRow) {
  const rows = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  const fields = Object.keys(filters);
  const matchingRows = [];
  rows.forEach(function (row, index) {
    const matched = fields.every(function (field) {
      const value = row[headers[field] - 1];
      const serialized = value instanceof Date ? value.toISOString() : String(value);
      return serialized === String(filters[field]);
    });
    if (matched) matchingRows.push(index + 2);
  });
  return matchingRows;
}

function readRowsByIndexes_(sheet, rowIndexes, headers) {
  if (!rowIndexes.length) return [];
  const wanted = {};
  rowIndexes.forEach(function (row) { wanted[row] = true; });
  const rowsByIndex = {};
  let start = rowIndexes[0];
  let end = start;
  function readBlock_(first, last) {
    const block = sheet.getRange(first, 1, last - first + 1, sheet.getLastColumn()).getValues();
    block.forEach(function (row, index) {
      const rowNumber = first + index;
      if (wanted[rowNumber]) rowsByIndex[rowNumber] = row;
    });
  }
  for (let index = 1; index < rowIndexes.length; index += 1) {
    if (rowIndexes[index] - start < 50) {
      end = rowIndexes[index];
      continue;
    }
    readBlock_(start, end);
    start = rowIndexes[index];
    end = start;
  }
  readBlock_(start, end);
  return rowIndexes.map(function (row) { return rowsByIndex[row]; });
}

function rowToRecord_(row, headers) {
  const record = {};
  Object.keys(headers).forEach(function (header) {
    const value = row[headers[header] - 1];
    record[header] = value instanceof Date ? value.toISOString() : value;
  });
  return record;
}

function getDataRevision_(sheetName) {
  if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && REQUEST_MEMO_.revisions && REQUEST_MEMO_.revisions[sheetName]) {
    return REQUEST_MEMO_.revisions[sheetName];
  }
  const key = 'erp-rev:' + sheetName;
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  if (cache) {
    const cached = cache.get(key);
    if (cached) {
      if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && REQUEST_MEMO_.revisions) {
        REQUEST_MEMO_.revisions[sheetName] = cached;
      }
      return cached;
    }
  }
  const rev = PropertiesService.getScriptProperties().getProperty('DATA_REVISION_' + sheetName) || '0';
  if (cache) cache.put(key, rev, 300);
  if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && REQUEST_MEMO_.revisions) {
    REQUEST_MEMO_.revisions[sheetName] = rev;
  }
  return rev;
}

function getDataEpoch_() {
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  return (cache && cache.get('erp-data-epoch')) || '0';
}

function bumpDataRevision_(sheetName) {
  const next = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('DATA_REVISION_' + sheetName, next);
  if (typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_) {
    if (REQUEST_MEMO_.revisions) REQUEST_MEMO_.revisions[sheetName] = next;
    if (REQUEST_MEMO_.sheetRows) delete REQUEST_MEMO_.sheetRows[sheetName];
  }
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  if (cache) {
    cache.put('erp-rev:' + sheetName, next, 300);
    cache.put('erp-data-epoch', next, 300);
    if (['Users', 'Roles', 'Permissions'].indexOf(sheetName) !== -1) {
      cache.put('erp-role-epoch', next, 300);
    }
    if (sheetName === 'Employees') {
      cache.put('erp-emp-epoch', next, 300);
    }
  }
}

function getRecord(sheetName, recordId) {
  const normalizedName = normalizeModuleName_(sheetName);
  requireModuleAccess_(normalizedName, 'read');
  const sheet = getDataSheet_(normalizedName);
  const row = findRowById_(sheet, String(recordId));
  if (!row) return null;
  return serializeRecord_(getRowObject_(sheet, row, getHeaderMap_(sheet)));
}

function appendAuditLog_(actorEmail, action, entityModule, entityId, oldValue, newValue) {
  const sheet = getDataSheet_('Audit_Logs');
  const headers = getHeaderMap_(sheet);
  const timestamp = new Date();
  const record = {
    ID: Utilities.getUuid(),
    Created_At: timestamp,
    Updated_At: timestamp,
    Employee_ID: getEmployeeId_(actorEmail),
    Actor_Email: actorEmail,
    Action: action,
    Entity_Module: entityModule,
    Entity_ID: entityId,
    Event_At: timestamp,
    Old_Value_JSON: oldValue === null ? '' : JSON.stringify(oldValue),
    New_Value_JSON: newValue === null ? '' : JSON.stringify(newValue),
  };
  sheet.appendRow(Object.keys(headers).map(function (header) {
    return record[header] === undefined ? '' : safeSheetValue_(record[header]);
  }));
}

function safeSheetValue_(value) {
  if (typeof value !== 'string' || !value.length) return value;
  const first = value.charAt(0);
  if (first === '=' || first === '+' || first === '@' || first === '\t' || first === '\r') {
    return "'" + value;
  }
  if (first === '-' && !/^-\d+(\.\d+)?$/.test(value.trim())) {
    return "'" + value;
  }
  return value;
}
