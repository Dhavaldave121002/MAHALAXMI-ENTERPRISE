const PLATFORM_NAMES = [
  'Amazon',
  'Flipkart',
  'Meesho',
  'Myntra',
  'JioMart',
  'IndiaMART',
  'Snapdeal',
  'Shopsy',
  'Walmart',
  'Shopify',
];

function getErpBootstrap() {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  const roleEpoch = cache ? (cache.get('erp-role-epoch') || '0') : '0';
  const bootCacheKey = 'erp-boot:' + roleEpoch + ':' + profile.role + ':' + email;
  if (cache) {
    const cached = cache.get(bootCacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch (error) { /* ignore malformed cache */ }
    }
  }
  const permissions = getPermissionSnapshot_(profile);
  const visibleModules = permissions.read.filter(function (name) {
    return name !== 'Product_Images';
  });
  const payload = {
    user: email,
    role: profile.role,
    modules: visibleModules,
    writableModules: permissions.write,
    creatableModules: permissions.create || [],
    updatableModules: permissions.update || [],
    approvableModules: permissions.approve,
    uploadableModules: permissions.upload,
    schemas: visibleModules.reduce(function (result, name) {
      result[name] = DATA_SCHEMAS[name];
      return result;
    }, {}),
    requiredFields: visibleModules.reduce(function (result, name) {
      result[name] = REQUIRED_FIELDS[name] || [];
      return result;
    }, {}),
    connection: getConnectionStatus_(),
  };
  if (cache) {
    const serialized = JSON.stringify(payload);
    if (serialized.length <= 90000) cache.put(bootCacheKey, serialized, 60);
  }
  return payload;
}

function getSystemStatus() {
  getRoleProfile_(getIdentity_());
  return getConnectionStatus_();
}

function getConnectionStatus_() {
  const properties = PropertiesService.getScriptProperties();
  const canCache = typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function';
  const cache = canCache ? CacheService.getScriptCache() : null;
  const cacheKey = 'erp-connection-status:v1';
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch (error) { /* ignore malformed cache */ }
    }
  }
  const spreadsheetId = properties.getProperty('MASTER_SPREADSHEET_ID');
  const spreadsheetStatus = { status: 'PENDING_CONFIGURATION', detail: 'Master spreadsheet has not been initialized.' };
  if (spreadsheetId) {
    try {
      const spreadsheet = (typeof getSpreadsheet_ === 'function')
        ? getSpreadsheet_()
        : SpreadsheetApp.openById(spreadsheetId);
      const missing = Object.keys(DATA_SCHEMAS).filter(function (name) {
        return !spreadsheet.getSheetByName(name);
      });
      spreadsheetStatus.status = missing.length ? 'PENDING_CONFIGURATION' : 'CONNECTED';
      spreadsheetStatus.detail = missing.length
        ? 'Missing tabs: ' + missing.join(', ')
        : 'Master spreadsheet opened and all ERP tabs are present.';
    } catch (error) {
      spreadsheetStatus.status = 'FAILED';
      spreadsheetStatus.detail = error.message;
    }
  }

  const driveStatus = { status: 'PENDING_CONFIGURATION', detail: 'Master Drive folder has not been created.' };
  try {
    const folders = DriveApp.getFoldersByName(STORAGE_CONFIG.rootFolderName);
    if (folders.hasNext()) {
      const root = folders.next();
      const missingFolders = STORAGE_CONFIG.folders.filter(function (name) {
        return !root.getFoldersByName(name).hasNext();
      });
      driveStatus.status = missingFolders.length ? 'PENDING_CONFIGURATION' : 'CONNECTED';
      driveStatus.detail = missingFolders.length
        ? 'Missing folders: ' + missingFolders.join(', ')
        : 'Master folder and all required storage folders are present.';
    }
  } catch (error) {
    driveStatus.status = 'FAILED';
    driveStatus.detail = error.message;
  }

  const status = {
    frontend: { status: 'CONNECTED', detail: 'Authenticated ERP web app loaded.' },
    authentication: { status: 'TESTED_SUCCESSFULLY', detail: 'ERP email/password identity was verified for this request.' },
    spreadsheet: spreadsheetStatus,
    drive: driveStatus,
    marketplace: {
      status: 'PENDING_CONFIGURATION',
      detail: 'Marketplace API credentials are not connected or verified.',
    },
    platformLogos: {
      status: 'PENDING_CONFIGURATION',
      detail: 'Use text identities until licensed brand artwork is uploaded and verified.',
    },
  };
  if (cache && spreadsheetStatus.status === 'CONNECTED' && driveStatus.status === 'CONNECTED') {
    cache.put(cacheKey, JSON.stringify(status), 300);
  }
  return status;
}

const OPTIONAL_NEW_TABS_ = ['Sales_Targets', 'Production_Bundles', 'Machine_Maintenance', 'Piece_Rates', 'Purchase_Returns'];

function readSheetRowsMemo_(sheet, sheetName) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const memoKey = sheetName || (typeof sheet.getName === 'function' ? sheet.getName() : '');
  const canMemo = typeof REQUEST_MEMO_ !== 'undefined' && REQUEST_MEMO_ && REQUEST_MEMO_.sheetRows && memoKey;
  if (canMemo && REQUEST_MEMO_.sheetRows[memoKey]) {
    return REQUEST_MEMO_.sheetRows[memoKey];
  }
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  if (canMemo) REQUEST_MEMO_.sheetRows[memoKey] = rows;
  return rows;
}

function getDashboardSnapshot() {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  profile.email = email;
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  const epoch = typeof getDataEpoch_ === 'function' ? getDataEpoch_() : '0';
  const cacheKey = 'erp-dash:' + profile.role + ':' + email + ':' + epoch;
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch (error) { /* ignore malformed cache */ }
    }
  }
  const access = getPermissionSnapshot_(profile);
  const spreadsheet = getSpreadsheet_();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const canRead = function (moduleName) { return access.read.indexOf(moduleName) !== -1; };
  const tableCount = function (moduleName) {
    if (!canRead(moduleName)) return null;
    const sheet = spreadsheet.getSheetByName(moduleName);
    if (!sheet && OPTIONAL_NEW_TABS_.indexOf(moduleName) !== -1) return null;
    if (!sheet) throw new Error('Database tab ' + moduleName + ' is missing. Run setupDatabaseSheets().');
    return Math.max(0, sheet.getLastRow() - 1);
  };

  const canReadCatalogCards = canReadProductCatalogCards_(profile, access);
  const products = canReadCatalogCards
    ? readProductCards_(spreadsheet, canRead('Inventory'), canRead('Product_Images') || isSalesTargetRole_(profile.role))
    : null;
  const orderCounts = ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders'].map(function (name) {
    return tableCount(name);
  });
  const totalOrders = orderCounts.some(function (count) { return count !== null; }) ? orderCounts.reduce(function (sum, count) {
    return sum + (count || 0);
  }, 0) : null;

  const snapshot = {
    today: today,
    kpis: {
      totalOrders: totalOrders,
      totalProducts: tableCount('Products'),
      todayProduction: canRead('Production_Entries') ? sumTodayProduction_(today, spreadsheet) : null,
      totalInventory: canRead('Inventory') ? sumInventoryBalances_(spreadsheet) : null,
      settledReceipts: canRead('Finance') ? sumReceiptTransactions_(spreadsheet) : null,
      totalTeam: tableCount('Employees'),
      overdueTasks: canRead('Tasks') || canRead('Design_Tasks') ? countOverdueTasks_(today, canRead, spreadsheet) : null,
    },
    production: (canRead('Production_Batches') && canRead('Production_Entries'))
      ? getProductionSummary_(today, spreadsheet)
      : null,
    counts: Object.keys(DATA_SCHEMAS).reduce(function (result, name) {
      if (['Audit_Logs', 'File_Metadata', 'Product_Images'].indexOf(name) === -1) result[name] = tableCount(name);
      return result;
    }, {}),
    products: products,
    platforms: canRead('Marketplace_Orders') ? getPlatformCounts_(spreadsheet) : null,
    salesTargets: profile.role === 'ADMIN' || isSalesTargetRole_(profile.role)
      ? getMonthlySalesTargetSummary_(profile, today.substring(0, 7), spreadsheet)
      : null,
    alerts: computeBusinessAlerts_(spreadsheet, access, today),
  };
  if (cache) {
    const serialized = JSON.stringify(snapshot);
    if (serialized.length <= 90000) cache.put(cacheKey, serialized, 120);
  }
  return snapshot;
}

function getProductLabelDownloads(options) {
  requireProductLabelReadAccess_();
  const filters = options && typeof options === 'object' ? options : {};
  const query = String(filters.query || '').trim().toLowerCase();
  const selectedPlatform = String(filters.platform || '').trim().toLowerCase();
  const offset = Math.max(0, Math.floor(Number(filters.offset) || 0));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(filters.limit) || 25)));
  const productsSheet = getDataSheet_('Products');
  const listingsSheet = getDataSheet_('Product_Listings');
  const metadataSheet = getDataSheet_('File_Metadata');
  const productsHeaders = getHeaderMap_(productsSheet);
  const listingsHeaders = getHeaderMap_(listingsSheet);
  const metadataHeaders = getHeaderMap_(metadataSheet);
  const readRecords = function (sheet, headers) {
    return sheet.getLastRow() < 2
      ? []
      : sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues()
        .map(function (row) { return rowToRecord_(row, headers); });
  };
  const productsById = {};
  readRecords(productsSheet, productsHeaders).forEach(function (product) {
    productsById[String(product.ID)] = product;
  });
  const latestLabelsByListing = {};
  readRecords(metadataSheet, metadataHeaders).forEach(function (file) {
    if (String(file.Record_Module) !== 'Product_Listings'
      || String(file.Purpose || '').trim().toLowerCase() !== 'platform-label'
      || String(file.MIME_Type || '').toLowerCase() !== 'application/pdf') return;
    latestLabelsByListing[String(file.Record_ID)] = {
      fileId: String(file.File_ID || ''),
      fileName: String(file.File_Name || ''),
    };
  });

  const allRecords = readRecords(listingsSheet, listingsHeaders).map(function (listing) {
    const product = productsById[String(listing.Product_ID)];
    if (!product) throw new Error('A product listing references a product that no longer exists.');
    const sku = String(product.SKU || '').trim();
    if (!sku) throw new Error('A product listing has no ERP SKU. Add the SKU before downloading labels.');
    const officialLabel = latestLabelsByListing[String(listing.ID)] || null;
    return {
      listingId: String(listing.ID || ''),
      sku: sku,
      productName: String(product.Product_Name || ''),
      platform: String(listing.Platform || ''),
      platformSku: String(listing.Platform_SKU || ''),
      officialPdfFileId: officialLabel ? officialLabel.fileId : '',
      officialPdfFileName: officialLabel ? officialLabel.fileName : '',
    };
  }).sort(function (left, right) {
    return left.platform.localeCompare(right.platform) || left.sku.localeCompare(right.sku);
  });
  const platforms = Array.from(new Set(allRecords.map(function (record) { return record.platform; }))).sort();
  const records = allRecords.filter(function (record) {
    const searchable = [record.sku, record.productName, record.platform, record.platformSku].join(' ').toLowerCase();
    return (!selectedPlatform || record.platform.toLowerCase() === selectedPlatform)
      && (!query || searchable.indexOf(query) !== -1);
  });
  return {
    records: records.slice(offset, offset + limit),
    offset: offset,
    limit: limit,
    total: records.length,
    platforms: platforms,
  };
}

function getMonthlySalesTargetSummary_(profile, month, spreadsheet) {
  const targetSheet = spreadsheet.getSheetByName('Sales_Targets');
  if (!targetSheet) return { month: month, configured: false, rows: [] };
  const targetHeaders = getHeaderMap_(targetSheet);
  const requiredHeaders = ['Target_Email', 'Target_Month', 'Target_Order_Count'];
  requiredHeaders.forEach(function (field) {
    if (!targetHeaders[field]) throw new Error('Sales_Targets is missing required column ' + field + '. Run setupDatabaseSheets().');
  });

  const employeeSheet = spreadsheet.getSheetByName('Employees');
  const employeeNames = {};
  const employeeIds = {};
  if (employeeSheet && employeeSheet.getLastRow() > 1) {
    const employeeHeaders = getHeaderMap_(employeeSheet);
    if (employeeHeaders.Email && employeeHeaders.ID) {
      const employeeRows = employeeSheet.getRange(2, 1, employeeSheet.getLastRow() - 1, employeeSheet.getLastColumn()).getValues();
      employeeRows.forEach(function (row) {
        const email = String(row[employeeHeaders.Email - 1] || '').trim().toLowerCase();
        if (!email) return;
        employeeIds[email] = String(row[employeeHeaders.ID - 1] || email);
        employeeNames[email] = employeeHeaders.Employee_Name
          ? String(row[employeeHeaders.Employee_Name - 1] || email)
          : email;
      });
    }
  }

  const targetRows = targetSheet.getLastRow() > 1
    ? targetSheet.getRange(2, 1, targetSheet.getLastRow() - 1, targetSheet.getLastColumn()).getValues()
    : [];
  const currentEmail = String(profile.email || '').trim().toLowerCase();
  const targets = targetRows.filter(function (row) {
    const email = String(row[targetHeaders.Target_Email - 1] || '').trim().toLowerCase();
    return String(row[targetHeaders.Target_Month - 1] || '').trim() === month
      && (profile.role === 'ADMIN' || email === currentEmail);
  }).map(function (row) {
    const email = String(row[targetHeaders.Target_Email - 1] || '').trim().toLowerCase();
    return {
      email: email,
      name: employeeNames[email] || email,
      target: Number(row[targetHeaders.Target_Order_Count - 1]) || 0,
      actual: 0,
    };
  });

  const targetsByEmployeeId = {};
  const targetsByEmail = {};
  targets.forEach(function (target) {
    const employeeId = String(employeeIds[target.email] || target.email).trim().toLowerCase();
    targetsByEmployeeId[employeeId] = target;
    targetsByEmail[target.email] = target;
  });
  if (targets.length) {
    ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders'].forEach(function (moduleName) {
      const sheet = getDashboardSheet_(spreadsheet, moduleName);
      const headers = getHeaderMap_(sheet);
      if (!headers.Employee_ID || !headers.Order_Date || sheet.getLastRow() < 2) return;
      const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
      rows.forEach(function (row) {
        const ownerId = String(row[headers.Employee_ID - 1] || '').trim().toLowerCase();
        const orderDate = row[headers.Order_Date - 1];
        const orderMonth = orderDate instanceof Date
          ? Utilities.formatDate(orderDate, Session.getScriptTimeZone(), 'yyyy-MM')
          : String(orderDate || '').substring(0, 7);
        if (orderMonth !== month) return;
        const target = targetsByEmployeeId[ownerId] || targetsByEmail[ownerId];
        if (target) target.actual += 1;
      });
    });
  }

  return {
    month: month,
    configured: true,
    rows: targets.map(function (target) {
      return {
        email: target.email,
        name: target.name,
        target: target.target,
        actual: target.actual,
        achievement: target.target > 0 ? Math.round((target.actual / target.target) * 100) : 0,
      };
    }).sort(function (first, second) {
      return first.name.localeCompare(second.name);
    }),
  };
}

function getMonthlyAccountingRecords(month, offset, limit) {
  const monthKey = String(month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
    throw new Error('Select a valid accounting month in YYYY-MM format.');
  }
  const profile = getRoleProfile_(getIdentity_());
  if (profile.role !== 'ADMIN') {
    throw new Error('Monthly accounting reports are available to administrators only.');
  }
  const access = getPermissionSnapshot_(profile);
  const requestedOffset = Number(offset || 0);
  const requestedLimit = Number(limit || 50);
  if (!isFinite(requestedOffset) || requestedOffset < 0
    || !isFinite(requestedLimit) || requestedLimit < 1) {
    throw new Error('Accounting record pagination values are invalid.');
  }
  const settings = {
    offset: Math.floor(requestedOffset),
    limit: Math.min(100, Math.floor(requestedLimit)),
  };
  const modules = [
    { name: 'Finance', dateField: 'Transaction_Date' },
    { name: 'Expenses', dateField: 'Expense_Date' },
  ].filter(function (module) {
    return access.read.indexOf(module.name) !== -1;
  });
  if (!modules.length) throw new Error('You do not have permission to view accounting records.');

  const spreadsheet = getSpreadsheet_();
  const records = [];
  modules.forEach(function (module) {
    const sheet = getDashboardSheet_(spreadsheet, module.name);
    const headers = getHeaderMap_(sheet);
    if (!headers[module.dateField] || sheet.getLastRow() < 2) return;
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    rows.forEach(function (row) {
      const dateValue = row[headers[module.dateField] - 1];
      const dateKey = dateValue instanceof Date
        ? Utilities.formatDate(dateValue, Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(dateValue || '').substring(0, 10);
      if (dateKey.substring(0, 7) !== monthKey) return;
      records.push({
        module: module.name,
        date: dateKey,
        record: serializeRecord_(rowToRecord_(row, headers)),
      });
    });
  });
  records.sort(function (a, b) {
    return b.date.localeCompare(a.date) || a.module.localeCompare(b.module);
  });
  return {
    records: records.slice(settings.offset, settings.offset + settings.limit),
    total: records.length,
    offset: settings.offset,
    limit: settings.limit,
  };
}

function readProductCards_(spreadsheet, canReadInventory, canReadProductImages) {
  const productSheet = getDashboardSheet_(spreadsheet, 'Products');
  const productHeaders = getHeaderMap_(productSheet);
  const products = productSheet.getLastRow() > 1
    ? productSheet.getRange(2, 1, Math.min(4, productSheet.getLastRow() - 1), productSheet.getLastColumn()).getValues()
    : [];
  const productIds = {};
  products.forEach(function (row) {
    productIds[String(row[productHeaders.ID - 1])] = true;
  });

  // Batch read images & inventory ONCE instead of N+1 TextFinder calls per product
  const imageByProduct = {};
  if (canReadProductImages) {
    const imageSheet = getDashboardSheet_(spreadsheet, 'Product_Images');
    const imageHeaders = getHeaderMap_(imageSheet);
    if (imageSheet.getLastRow() > 1 && imageHeaders.Product_ID && imageHeaders.File_ID) {
      const imageRows = imageSheet.getRange(2, 1, imageSheet.getLastRow() - 1, imageSheet.getLastColumn()).getValues();
      imageRows.forEach(function (imageRow) {
        const pid = String(imageRow[imageHeaders.Product_ID - 1]);
        if (!productIds[pid] || imageByProduct[pid]) return;
        const fileId = String(imageRow[imageHeaders.File_ID - 1] || '');
        if (fileId) imageByProduct[pid] = fileId;
      });
    }
  }

  const stockByProduct = {};
  if (canReadInventory) {
    const inventorySheet = getDashboardSheet_(spreadsheet, 'Inventory');
    const inventoryHeaders = getHeaderMap_(inventorySheet);
    if (inventorySheet.getLastRow() > 1 && inventoryHeaders.Item_ID && inventoryHeaders.Item_Type && inventoryHeaders.Quantity) {
      const inventoryRows = readSheetRowsMemo_(inventorySheet, 'Inventory');
      inventoryRows.forEach(function (invRow) {
        const pid = String(invRow[inventoryHeaders.Item_ID - 1]);
        if (!productIds[pid]) return;
        if (String(invRow[inventoryHeaders.Item_Type - 1]).toUpperCase() !== 'PRODUCT') return;
        stockByProduct[pid] = (stockByProduct[pid] || 0) + (Number(invRow[inventoryHeaders.Quantity - 1]) || 0);
      });
    }
  }

  return products.map(function (row) {
    const id = String(row[productHeaders.ID - 1]);
    return {
      id: id,
      name: row[productHeaders.Product_Name - 1],
      sku: row[productHeaders.SKU - 1],
      price: row[productHeaders.Selling_Price - 1],
      stock: canReadInventory ? (stockByProduct[id] || 0) : null,
      status: row[productHeaders.Status - 1],
      imageFileId: imageByProduct[id] || '',
      imageUrl: productHeaders.Image_URL ? String(row[productHeaders.Image_URL - 1] || '').trim() : '',
    };
  });
}

function findDashboardRowsByValue_(sheet, column, value) {
  if (!sheet || !column || sheet.getLastRow() < 2) return [];
  const matches = sheet.getRange(2, column, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true)
    .findAll()
    .map(function (range) { return range.getRow(); });
  return readRowsByIndexes_(sheet, matches, getHeaderMap_(sheet));
}

function getDashboardSheet_(spreadsheet, sheetName) {
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) throw new Error('Database tab ' + sheetName + ' is missing. Run setupDatabaseSheets().');
  return sheet;
}

function sumInventoryBalances_(spreadsheet) {
  const sheet = getDashboardSheet_(spreadsheet, 'Inventory');
  const headers = getHeaderMap_(sheet);
  if (!headers.Quantity || sheet.getLastRow() < 2) return 0;
  const values = readSheetRowsMemo_(sheet, 'Inventory');
  return values.reduce(function (sum, row) {
    return sum
      + (Number(row[headers.Quantity - 1]) || 0)
      + (headers.Reserved_Quantity ? Number(row[headers.Reserved_Quantity - 1]) || 0 : 0);
  }, 0);
}

function sumTodayProduction_(today, spreadsheet) {
  const sheet = getDashboardSheet_(spreadsheet, 'Production_Entries');
  const headers = getHeaderMap_(sheet);
  if (!headers.Entry_Date || !headers.Quantity || sheet.getLastRow() < 2) return 0;
  const rows = readSheetRowsMemo_(sheet, 'Production_Entries');
  return rows.reduce(function (sum, row) {
    const date = row[headers.Entry_Date - 1];
    const dateKey = date instanceof Date
      ? Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(date).substring(0, 10);
    return dateKey === today ? sum + (Number(row[headers.Quantity - 1]) || 0) : sum;
  }, 0);
}

function getProductionSummary_(today, spreadsheet) {
  const entrySheet = getDashboardSheet_(spreadsheet, 'Production_Entries');
  const batchSheet = getDashboardSheet_(spreadsheet, 'Production_Batches');
  const entryHeaders = getHeaderMap_(entrySheet);
  const batchHeaders = getHeaderMap_(batchSheet);
  const entryRows = readSheetRowsMemo_(entrySheet, 'Production_Entries');
  const batchRows = readSheetRowsMemo_(batchSheet, 'Production_Batches');

  const todayEntries = entryRows.filter(function (row) {
    const date = row[entryHeaders.Entry_Date - 1];
    const dateKey = date instanceof Date
      ? Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(date).substring(0, 10);
    return dateKey === today;
  });
  const batchById = {};
  batchRows.forEach(function (row) {
    batchById[String(row[batchHeaders.ID - 1])] = row;
  });
  const activeBatchIds = {};
  todayEntries.forEach(function (row) {
    activeBatchIds[String(row[entryHeaders.Batch_ID - 1] || '')] = true;
  });

  const todayBatches = batchRows.filter(function (row) {
    return activeBatchIds[String(row[batchHeaders.ID - 1])];
  });
  const machines = readLookupRows_(spreadsheet, 'Machines', ['ID', 'Machine_Code', 'Machine_Name']);
  const products = readLookupRows_(spreadsheet, 'Products', ['ID', 'SKU', 'Product_Name']);
  const employees = readLookupRows_(spreadsheet, 'Employees', ['ID', 'Employee_Code', 'Employee_Name']);

  const target = todayBatches.reduce(function (sum, row) {
    return sum + (Number(row[batchHeaders.Target_Qty - 1]) || 0);
  }, 0);
  const actual = todayEntries.reduce(function (sum, row) {
    return sum + (Number(row[entryHeaders.Quantity - 1]) || 0);
  }, 0);
  const passed = todayBatches.reduce(function (sum, row) {
    return sum + (Number(row[batchHeaders.Passed_Qty - 1]) || 0);
  }, 0);
  const rejected = todayBatches.reduce(function (sum, row) {
    return sum + (Number(row[batchHeaders.Rejected_Qty - 1]) || 0);
  }, 0);

  return {
    target: target,
    actual: actual,
    passed: passed,
    rejected: rejected,
    gap: target - actual,
    achievement: target > 0 ? Math.round((actual / target) * 100) : 0,
    machines: summarizeProductionRows_('machine', todayEntries, todayBatches, entryHeaders, batchHeaders, machines),
    products: summarizeProductionRows_('product', todayEntries, todayBatches, entryHeaders, batchHeaders, products),
    operators: summarizeProductionRows_('operator', todayEntries, todayBatches, entryHeaders, batchHeaders, employees),
  };
}

function getCuttingReport(startDate, endDate) {
  requireModuleAccess_('Cutting_Entries', 'read');
  const start = String(startDate || '').trim();
  const end = String(endDate || '').trim();
  if (start) validateCalendarDate_(start, 'Period_Start');
  if (end) validateCalendarDate_(end, 'Period_End');
  if (start && end && start > end) {
    throw new Error('Period_Start must be on or before Period_End.');
  }

  const spreadsheet = getSpreadsheet_();
  const entriesSheet = getDashboardSheet_(spreadsheet, 'Cutting_Entries');
  const productsSheet = getDashboardSheet_(spreadsheet, 'Products');
  const entryHeaders = getHeaderMap_(entriesSheet);
  const productHeaders = getHeaderMap_(productsSheet);
  const productRows = productsSheet.getLastRow() > 1
    ? productsSheet.getRange(2, 1, productsSheet.getLastRow() - 1, productsSheet.getLastColumn()).getValues()
    : [];
  const productsById = {};
  productRows.forEach(function (row) {
    const id = String(row[productHeaders.ID - 1] || '');
    if (!id) return;
    productsById[id] = {
      sku: String(row[productHeaders.SKU - 1] || ''),
      name: String(row[productHeaders.Product_Name - 1] || ''),
    };
  });

  const entryRows = entriesSheet.getLastRow() > 1
    ? entriesSheet.getRange(2, 1, entriesSheet.getLastRow() - 1, entriesSheet.getLastColumn()).getValues()
    : [];
  const productImageFileIds = getProductImageFileIds_(spreadsheet);
  const grouped = {};
  const totalsByUnit = {};
  const productIds = {};
  let entryCount = 0;
  entryRows.forEach(function (row) {
    const entryDate = cuttingReportDate_(row[entryHeaders.Entry_Date - 1]);
    if ((start && entryDate < start) || (end && entryDate > end)) return;
    const productId = String(row[entryHeaders.Product_ID - 1] || '');
    const unit = String(row[entryHeaders.Unit - 1] || '');
    const quantity = Number(row[entryHeaders.Quantity - 1]);
    if (!productId || !isFinite(quantity) || quantity <= 0) {
      throw new Error('A cutting entry has invalid product or quantity data; correct it before generating the report.');
    }

    const key = productId + '\u0000' + unit;
    if (!grouped[key]) {
      const product = productsById[productId] || {};
      grouped[key] = {
        productId: productId,
        productSku: product.sku || '',
        productName: product.name || 'Product no longer in catalog',
        imageFileId: productImageFileIds[productId] || '',
        unit: unit,
        quantity: 0,
        entries: 0,
        lastCutDate: entryDate,
      };
    }
    grouped[key].quantity += quantity;
    grouped[key].entries += 1;
    if (entryDate > grouped[key].lastCutDate) grouped[key].lastCutDate = entryDate;
    totalsByUnit[unit] = (totalsByUnit[unit] || 0) + quantity;
    productIds[productId] = true;
    entryCount += 1;
  });

  return {
    startDate: start,
    endDate: end,
    entryCount: entryCount,
    productCount: Object.keys(productIds).length,
    totalsByUnit: Object.keys(totalsByUnit).sort().map(function (unit) {
      return { unit: unit, quantity: totalsByUnit[unit] };
    }),
    products: Object.keys(grouped).map(function (key) { return grouped[key]; }).sort(function (a, b) {
      return a.productName.localeCompare(b.productName) || a.unit.localeCompare(b.unit);
    }),
  };
}

function cuttingReportDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  const date = String(value || '').trim().substring(0, 10);
  validateCalendarDate_(date, 'Entry_Date');
  return date;
}

function getProductImageFileIds_(spreadsheet) {
  const imageSheet = getDashboardSheet_(spreadsheet, 'Product_Images');
  const headers = getHeaderMap_(imageSheet);
  if (!headers.Product_ID || !headers.File_ID) return {};
  const rows = imageSheet.getLastRow() > 1
    ? imageSheet.getRange(2, 1, imageSheet.getLastRow() - 1, imageSheet.getLastColumn()).getValues()
    : [];
  const images = {};
  rows.forEach(function (row) {
    const productId = String(row[headers.Product_ID - 1] || '');
    const fileId = String(row[headers.File_ID - 1] || '');
    if (!productId || !fileId) return;
    if (headers.Purpose && String(row[headers.Purpose - 1] || '').toLowerCase() !== 'product') return;
    const version = headers.Version_Number ? Number(row[headers.Version_Number - 1]) || 0 : 0;
    if (!images[productId] || version >= images[productId].version) {
      images[productId] = {
        version: version,
        fileId: fileId,
      };
    }
  });
  return Object.keys(images).reduce(function (result, productId) {
    result[productId] = images[productId].fileId;
    return result;
  }, {});
}

function readLookupRows_(spreadsheet, sheetName, fields) {
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return {};
  const headers = getHeaderMap_(sheet);
  const rows = readSheetRowsMemo_(sheet, sheetName);
  const lookup = {};
  rows.forEach(function (row) {
    const id = String(row[headers.ID - 1] || '');
    if (!id) return;
    lookup[id] = fields.reduce(function (result, field) {
      if (headers[field]) result[field] = row[headers[field] - 1];
      return result;
    }, {});
  });
  return lookup;
}

function getProductionProductOptions() {
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  const allowed = [
    'Products', 'Product_Variants', 'Production_Entries', 'Cutting_Entries',
    'Product_Listings', 'Sales_Order_Items', 'Production_Bundles',
    'Production_Batches', 'Production_Plans', 'Piece_Rates', 'QC_Inspections',
  ].some(function (moduleName) { return permissions.read.indexOf(moduleName) !== -1; });
  if (!allowed) throw new Error('Your role is not permitted to select ERP products.');

  const spreadsheet = getSpreadsheet_();
  const productSheet = getDashboardSheet_(spreadsheet, 'Products');
  const productHeaders = getHeaderMap_(productSheet);
  const productRows = productSheet.getLastRow() > 1
    ? productSheet.getRange(2, 1, productSheet.getLastRow() - 1, productSheet.getLastColumn()).getValues()
    : [];

  const imageByProduct = getProductImageFileIds_(spreadsheet);

  return productRows.map(function (row) {
    const id = String(row[productHeaders.ID - 1] || '');
    if (!id) return null;
    return {
      id: id,
      name: String(row[productHeaders.Product_Name - 1] || ''),
      sku: String(row[productHeaders.SKU - 1] || ''),
      status: String(row[productHeaders.Status - 1] || 'ACTIVE').toUpperCase(),
      imageFileId: imageByProduct[id] || '',
      imageUrl: productHeaders.Image_URL ? String(row[productHeaders.Image_URL - 1] || '').trim() : '',
    };
  }).filter(function (product) {
    return product && product.id && product.name;
  }).sort(function (left, right) {
    return left.name.localeCompare(right.name);
  });
}

function getSalesOrderItemOptions() {
  const identity = requireModuleAccess_('Sales_Order_Items', 'create');
  const profile = getRoleProfile_(identity.email);
  const permissions = getPermissionSnapshot_(profile);
  const spreadsheet = getSpreadsheet_();
  const orderModules = ORDER_SHEETS.filter(function (moduleName) {
    return permissions.read.indexOf(moduleName) !== -1;
  });
  orderModules.concat(['Products']).forEach(function (moduleName) {
    const sheet = spreadsheet.getSheetByName(moduleName);
    if (!sheet) throw new Error('Database tab ' + moduleName + ' is missing. Run setupDatabaseSheets().');
  });
  const orders = [];
  orderModules.forEach(function (moduleName) {
    requireAccountingHeaders_(spreadsheet.getSheetByName(moduleName), moduleName, ['ID', 'Order_Number', 'Order_Date', 'Status']);
    const records = readLookupRows_(spreadsheet, moduleName, ['Order_Number', 'Order_Date', 'Status']);
    Object.keys(records).forEach(function (id) {
      orders.push({
        id: id,
        module: moduleName,
        number: String(records[id].Order_Number || id),
        date: getAccountingDateKey_(records[id].Order_Date),
        status: String(records[id].Status || ''),
      });
    });
  });
  requireAccountingHeaders_(spreadsheet.getSheetByName('Products'), 'Products', ['ID', 'SKU', 'Product_Name', 'Cost_Price']);
  const products = readLookupRows_(spreadsheet, 'Products', ['SKU', 'Product_Name', 'Cost_Price']);
  const productImageFileIds = getProductImageFileIds_(spreadsheet);
  return {
    orderModules: orderModules,
    orders: orders,
    products: Object.keys(products).filter(function (id) {
      const cost = Number(products[id].Cost_Price);
      return isFinite(cost) && cost > 0;
    }).map(function (id) {
      return {
        id: id,
        sku: String(products[id].SKU || ''),
        name: String(products[id].Product_Name || ''),
        imageFileId: productImageFileIds[id] || '',
      };
    }),
  };
}

function getMonthlyProfitAndLoss(month) {
  const monthKey = String(month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
    throw new Error('Select a valid accounting month in YYYY-MM format.');
  }
  const profile = getRoleProfile_(getIdentity_());
  if (profile.role !== 'ADMIN') throw new Error('Profit and loss reports are available to administrators only.');

  const spreadsheet = getSpreadsheet_();
  const orders = {};
  const recognizedStatuses = ['DELIVERED', 'COMPLETED', 'FULFILLED'];
  ORDER_SHEETS.concat(['Sales_Order_Items', 'Expenses']).forEach(function (moduleName) {
    if (!spreadsheet.getSheetByName(moduleName)) {
      throw new Error('Database tab ' + moduleName + ' is missing. Run setupDatabaseSheets().');
    }
  });
  ORDER_SHEETS.forEach(function (moduleName) {
    const sheet = spreadsheet.getSheetByName(moduleName);
    const headers = requireAccountingHeaders_(sheet, moduleName, ['ID', 'Order_Date', 'Status']);
    if (sheet.getLastRow() < 2) return;
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    rows.forEach(function (row) {
      const date = getAccountingDateKey_(row[headers.Order_Date - 1]);
      const status = String(row[headers.Status - 1] || '').trim().toUpperCase();
      const id = String(row[headers.ID - 1] || '');
      if (!id || date.substring(0, 7) !== monthKey || recognizedStatuses.indexOf(status) === -1) return;
      orders[moduleName + ':' + id] = { module: moduleName, id: id, lineCount: 0 };
    });
  });

  let grossSales = 0;
  let discounts = 0;
  let refunds = 0;
  let taxes = 0;
  let costOfGoodsSold = 0;
  let platformFees = 0;
  let courierFees = 0;
  let unitemizedOrders = 0;
  let linesMissingCost = 0;
  let itemizedOrders = 0;
  let invalidLines = 0;
  const lineSheet = spreadsheet.getSheetByName('Sales_Order_Items');
  const lineHeaders = requireAccountingHeaders_(lineSheet, 'Sales_Order_Items', ['Order_Module', 'Order_ID', 'Quantity', 'Unit_Sale_Price', 'Unit_Cost_Price', 'Discount_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee', 'Refund_Amount']);
  if (lineSheet.getLastRow() > 1) {
    const headers = lineHeaders;
    const rows = lineSheet.getRange(2, 1, lineSheet.getLastRow() - 1, lineSheet.getLastColumn()).getValues();
    rows.forEach(function (row) {
      const key = String(row[headers.Order_Module - 1] || '') + ':' + String(row[headers.Order_ID - 1] || '');
      const order = orders[key];
      if (!order) return;
      const quantity = Number(row[headers.Quantity - 1]);
      const unitPrice = Number(row[headers.Unit_Sale_Price - 1]);
      order.lineCount += 1;
      const amounts = ['Discount_Amount', 'Refund_Amount', 'Tax_Amount', 'Platform_Fee', 'Courier_Fee'].map(function (field) {
        const value = row[headers[field] - 1];
        return value === '' || value === null || value === undefined ? NaN : Number(value);
      });
      if (!isFinite(quantity) || quantity <= 0 || !isFinite(unitPrice) || unitPrice < 0
        || amounts.some(function (amount) { return !isFinite(amount) || amount < 0; })
        || amounts[0] + amounts[1] + amounts[2] > quantity * unitPrice) {
        invalidLines += 1;
        return;
      }
      grossSales += quantity * unitPrice;
      discounts += amounts[0];
      refunds += amounts[1];
      taxes += amounts[2];
      platformFees += amounts[3];
      courierFees += amounts[4];
      const unitCost = Number(row[headers.Unit_Cost_Price - 1]);
      if (!isFinite(unitCost) || unitCost <= 0) linesMissingCost += 1;
      else costOfGoodsSold += quantity * unitCost;
    });
  }
  Object.keys(orders).forEach(function (key) {
    if (orders[key].lineCount) itemizedOrders += 1;
    else unitemizedOrders += 1;
  });

  let otherExpenses = 0;
  let invalidExpenses = 0;
  const expenseSheet = spreadsheet.getSheetByName('Expenses');
  const expenseHeaders = requireAccountingHeaders_(expenseSheet, 'Expenses', ['Expense_Date', 'Amount']);
  if (expenseSheet && expenseSheet.getLastRow() > 1) {
    const headers = expenseHeaders;
    const rows = expenseSheet.getRange(2, 1, expenseSheet.getLastRow() - 1, expenseSheet.getLastColumn()).getValues();
    rows.forEach(function (row) {
      const expenseDate = getAccountingDateKey_(row[headers.Expense_Date - 1]);
      if (!isValidAccountingDateKey_(expenseDate)) {
        invalidExpenses += 1;
        return;
      }
      if (expenseDate.substring(0, 7) !== monthKey) return;
      const amount = Number(row[headers.Amount - 1]);
      if (!isFinite(amount) || amount <= 0) invalidExpenses += 1;
      else otherExpenses += amount;
    });
  }

  const netSales = grossSales - discounts - refunds - taxes;
  const isComplete = unitemizedOrders === 0 && linesMissingCost === 0 && invalidLines === 0 && invalidExpenses === 0;
  const grossProfit = isComplete ? netSales - costOfGoodsSold : null;
  const netProfit = isComplete
    ? grossProfit - platformFees - courierFees - otherExpenses
    : null;
  return {
    month: monthKey,
    recognizedOrders: Object.keys(orders).length,
    itemizedOrders: itemizedOrders,
    unitemizedOrders: unitemizedOrders,
    linesMissingCost: linesMissingCost,
    invalidLines: invalidLines,
    invalidExpenses: invalidExpenses,
    grossSales: grossSales,
    discounts: discounts,
    refunds: refunds,
    taxesExcluded: taxes,
    netSales: netSales,
    costOfGoodsSold: costOfGoodsSold,
    grossProfit: grossProfit,
    platformFees: platformFees,
    courierFees: courierFees,
    otherExpenses: otherExpenses,
    netProfit: netProfit,
    isComplete: isComplete,
  };
}

function getAccountingDateKey_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(value || '').substring(0, 10);
}

function requireAccountingHeaders_(sheet, moduleName, fields) {
  if (!sheet) throw new Error('Database tab ' + moduleName + ' is missing. Run setupDatabaseSheets().');
  const headers = getHeaderMap_(sheet);
  fields.forEach(function (field) {
    if (!headers[field]) throw new Error('Database tab ' + moduleName + ' is missing the ' + field + ' column. Run setupDatabaseSheets().');
  });
  return headers;
}

function isValidAccountingDateKey_(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

function getInventoryItemOptions(itemType) {
  const type = String(itemType || '');
  const sheetName = type === 'PRODUCT' ? 'Products'
    : type === 'RAW_MATERIAL' ? 'Raw_Materials'
      : '';
  if (!sheetName) throw new Error('Choose a valid inventory item type.');

  requireModuleAccess_('Inventory_Transactions', 'create');
  const fields = type === 'PRODUCT' ? ['SKU', 'Product_Name'] : ['Material_Code', 'Material_Name'];
  const spreadsheet = getSpreadsheet_();
  const rows = readLookupRows_(spreadsheet, sheetName, fields);
  const productImageFileIds = type === 'PRODUCT' ? getProductImageFileIds_(spreadsheet) : {};
  const codeField = type === 'PRODUCT' ? 'SKU' : 'Material_Code';
  const nameField = type === 'PRODUCT' ? 'Product_Name' : 'Material_Name';
  return Object.keys(rows).map(function (id) {
    return {
      id: id,
      code: String(rows[id][codeField] || ''),
      name: String(rows[id][nameField] || ''),
      imageFileId: productImageFileIds[id] || '',
    };
  }).filter(function (item) {
    return item.code || item.name;
  });
}

function summarizeProductionRows_(kind, entries, batches, entryHeaders, batchHeaders, lookup) {
  const groups = {};
  const batchById = {};
  batches.forEach(function (row) {
    batchById[String(row[batchHeaders.ID - 1] || '')] = row;
  });

  entries.forEach(function (row) {
    let id = '';
    if (kind === 'machine') {
      id = String(row[entryHeaders.Machine_ID - 1] || '');
    } else if (kind === 'product') {
      id = String(row[entryHeaders.Product_ID - 1] || '');
    } else {
      const batchId = String(row[entryHeaders.Batch_ID - 1] || '');
      const batchRow = batchId ? batchById[batchId] : null;
      const batchOperatorId = batchRow && batchHeaders.Operator_Employee_ID
        ? String(batchRow[batchHeaders.Operator_Employee_ID - 1] || '')
        : '';
      const entryOperatorName = entryHeaders.Operator_Name
        ? String(row[entryHeaders.Operator_Name - 1] || '').trim()
        : '';
      id = batchOperatorId || (entryOperatorName ? 'NAME:' + entryOperatorName : '');
    }
    if (!id) id = 'UNASSIGNED';
    if (!groups[id]) groups[id] = { id: id, target: 0, actual: 0, passed: 0, rejected: 0 };
    groups[id].actual += Number(row[entryHeaders.Quantity - 1]) || 0;
  });

  batches.forEach(function (row) {
    let id = '';
    if (kind === 'machine') id = String(row[batchHeaders.Machine_ID - 1] || '');
    if (kind === 'product') id = String(row[batchHeaders.Product_ID - 1] || '');
    if (kind === 'operator') id = String(row[batchHeaders.Operator_Employee_ID - 1] || '');
    if (!id) id = 'UNASSIGNED';
    if (!groups[id]) groups[id] = { id: id, target: 0, actual: 0, passed: 0, rejected: 0 };
    groups[id].target += Number(row[batchHeaders.Target_Qty - 1]) || 0;
    groups[id].passed += Number(row[batchHeaders.Passed_Qty - 1]) || 0;
    groups[id].rejected += Number(row[batchHeaders.Rejected_Qty - 1]) || 0;
  });

  return Object.keys(groups).map(function (id) {
    const group = groups[id];
    const lookupRow = lookup[id] || {};
    let name = id === 'UNASSIGNED' ? 'Unassigned' : id.indexOf('NAME:') === 0 ? id.slice(5) : id;
    if (kind === 'machine') name = lookupRow.Machine_Name || lookupRow.Machine_Code || name;
    if (kind === 'product') name = lookupRow.Product_Name || lookupRow.SKU || name;
    if (kind === 'operator' && id.indexOf('NAME:') !== 0) name = lookupRow.Employee_Name || lookupRow.Employee_Code || name;
    return {
      id: id,
      name: name,
      target: group.target,
      actual: group.actual,
      passed: group.passed,
      rejected: group.rejected,
      gap: group.target - group.actual,
      achievement: group.target > 0 ? Math.round((group.actual / group.target) * 100) : 0,
    };
  }).sort(function (a, b) {
    return String(a.name).localeCompare(String(b.name));
  });
}

function sumReceiptTransactions_(spreadsheet) {
  const sheet = getDashboardSheet_(spreadsheet, 'Finance');
  const headers = getHeaderMap_(sheet);
  if (!headers.Transaction_Type || !headers.Amount || sheet.getLastRow() < 2) return 0;
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  return rows.reduce(function (sum, row) {
    const transactionType = String(row[headers.Transaction_Type - 1]).toUpperCase();
    return transactionType === 'RECEIPT' || transactionType === 'SETTLEMENT_RECEIPT'
      ? sum + (Number(row[headers.Amount - 1]) || 0)
      : sum;
  }, 0);
}

function countOverdueTasks_(today, canRead, spreadsheet) {
  return ['Tasks', 'Design_Tasks'].reduce(function (count, name) {
    if (!canRead(name)) return count;
    const sheet = getDashboardSheet_(spreadsheet, name);
    const headers = getHeaderMap_(sheet);
    if (!headers.Due_Date || !headers.Status || sheet.getLastRow() < 2) return count;
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    return count + rows.filter(function (row) {
      const dueDate = row[headers.Due_Date - 1];
      const due = dueDate instanceof Date
        ? Utilities.formatDate(dueDate, Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(dueDate).substring(0, 10);
      const status = String(row[headers.Status - 1]).toUpperCase();
      return due && due < today && ['DONE', 'COMPLETED', 'CANCELLED', 'CLOSED'].indexOf(status) === -1;
    }).length;
  }, 0);
}

function getPlatformCounts_(spreadsheet) {
  const sheet = getDashboardSheet_(spreadsheet, 'Marketplace_Orders');
  const headers = getHeaderMap_(sheet);
  const result = PLATFORM_NAMES.map(function (name) {
    return { name: name, orders: 0, pending: 0, ready: 0, dispatched: 0, returns: 0 };
  });
  if (!headers.Marketplace || sheet.getLastRow() < 2) return result;
  const rows = readSheetRowsMemo_(sheet, 'Marketplace_Orders');
  rows.forEach(function (row) {
    const platform = result.filter(function (item) {
      return item.name.toLowerCase() === String(row[headers.Marketplace - 1]).toLowerCase();
    })[0];
    if (!platform) return;
    platform.orders += 1;
    const status = headers.Status ? String(row[headers.Status - 1]).toUpperCase() : '';
    if (status.indexOf('PENDING') !== -1) platform.pending += 1;
    if (status.indexOf('READY') !== -1) platform.ready += 1;
    if (status.indexOf('DISPATCH') !== -1 || status.indexOf('SHIPPED') !== -1) platform.dispatched += 1;
    if (status.indexOf('RETURN') !== -1) platform.returns += 1;
  });
  return result;
}

function searchRecords(sheetName, query, options) {
  const moduleName = normalizeModuleName_(sheetName);
  requireModuleAccess_(moduleName, 'read');
  const search = String(query || '').trim();
  if (!search) return listRecords(moduleName, options);
  if (search.length > 100) throw new Error('Search queries must be 100 characters or fewer.');

  const sheet = getDataSheet_(moduleName);
  const headers = getHeaderMap_(sheet);
  const settings = options || {};
  const offset = Math.max(0, Number(settings.offset) || 0);
  const limit = Math.min(200, Math.max(1, Number(settings.limit) || 100));
  const revision = typeof getDataRevision_ === 'function'
    ? getDataRevision_(moduleName)
    : (PropertiesService.getScriptProperties().getProperty('DATA_REVISION_' + moduleName) || '0');
  const cache = CacheService.getScriptCache();
  const cacheKey = getListCacheKey_(moduleName, revision, { _search: search }, offset, limit);
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const searchable = Object.keys(headers).filter(function (name) {
    return /(name|sku|code|number|title|description|email|phone|platform|status|source|category|type|batch|shift|location|tracking|carrier|department|role)/i.test(name);
  });
  const rowMatches = {};
  if (sheet.getLastRow() > 1) {
    searchable.forEach(function (field) {
      sheet.getRange(2, headers[field], sheet.getLastRow() - 1, 1)
        .createTextFinder(search)
        .matchCase(false)
        .findAll()
        .forEach(function (range) { rowMatches[range.getRow()] = true; });
    });
  }
  const matchingRows = Object.keys(rowMatches).map(Number).sort(function (a, b) { return a - b; });
  const pageRows = readRowsByIndexes_(sheet, matchingRows.slice(offset, offset + limit), headers);
  const result = {
    records: pageRows.map(function (row) { return rowToRecord_(row, headers); }),
    offset: offset,
    limit: limit,
    total: matchingRows.length,
  };
  const serialized = JSON.stringify(result);
  if (Utilities.newBlob(serialized).getBytes().length <= 90000) cache.put(cacheKey, serialized, 30);
  return result;
}

const INVENTORY_DIRECTIONS = {
  RECEIPT: 1,
  QC_PASS: 1,
  RETURN_RESALE: 1,
  TRANSFER_IN: 1,
  ADJUSTMENT_IN: 1,
  SALE_RESERVATION: -1,
  DISPATCH: 0,
  TRANSFER_OUT: -1,
  ADJUSTMENT_OUT: -1,
};

function postInventoryMovement(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Inventory movement data is required.');
  const identity = requireModuleAccess_('Inventory_Transactions', 'write');
  const itemType = String(payload.itemType || '').toUpperCase();
  const itemSheet = itemType === 'PRODUCT' ? 'Products' : itemType === 'RAW_MATERIAL' ? 'Raw_Materials' : '';
  if (!itemSheet) throw new Error('itemType must be PRODUCT or RAW_MATERIAL.');
  const itemId = String(payload.itemId || '');
  requireRecordExists_(itemSheet, itemId);
  const location = String(payload.location || '').trim();
  const transactionType = String(payload.transactionType || '').toUpperCase();
  const direction = INVENTORY_DIRECTIONS[transactionType];
  if (direction === undefined) throw new Error('Unsupported inventory transaction type.');
  if (identity.role === 'SUPERVISOR') {
    const supervisorTypes = ['RECEIPT', 'TRANSFER_IN', 'TRANSFER_OUT'];
    if (supervisorTypes.indexOf(transactionType) === -1) {
      throw new Error('Supervisor stock movements are limited to receipts and stock transfers.');
    }
    if (transactionType === 'RECEIPT' && location !== 'RAW_PRODUCTION') {
      throw new Error('Supervisor receipts must be entered at RAW_PRODUCTION.');
    }
    if (transactionType === 'TRANSFER_OUT' && location !== 'RAW_PRODUCTION') {
      throw new Error('Supervisor transfer-out must start at RAW_PRODUCTION.');
    }
    if (transactionType === 'TRANSFER_IN' && location !== 'FINISHED_GOODS') {
      throw new Error('Supervisor transfer-in must finish at FINISHED_GOODS.');
    }
  }
  const quantity = Number(payload.quantity);
  if (!isFinite(quantity) || quantity <= 0) throw new Error('quantity must be a positive number.');
  const idempotencyKey = String(payload.idempotencyKey || '').trim();
  if (!idempotencyKey) throw new Error('An idempotencyKey is required for every stock movement.');
  if (!location) throw new Error('A stock location is required.');
  const sourceModule = String(payload.sourceModule || '');
  const sourceId = String(payload.sourceId || '');
  const batchId = String(payload.batchId || '');
  if (batchId) requireRecordExists_('Production_Batches', batchId);
  if (transactionType.indexOf('ADJUSTMENT_') === 0 && identity.role !== 'ADMIN') {
    throw new Error('Only an administrator can post inventory adjustments.');
  }

  const ledger = getDataSheet_('Inventory_Transactions');
  const balanceSheet = getDataSheet_('Inventory');
  const ledgerHeaders = getHeaderMap_(ledger);
  const balanceHeaders = getHeaderMap_(balanceSheet);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let ledgerRow = 0;
  let balanceRow = 0;
  let previousBalance = null;
  let newBalanceCreated = false;
  try {
    const duplicate = findUniqueValueRow_(ledger, ledgerHeaders.Idempotency_Key, idempotencyKey);
    if (duplicate) throw new Error('This inventory idempotency key has already been used.');
    validateMovementSource_(transactionType, itemType, sourceModule, sourceId, itemId, quantity, batchId, location);
    const existing = findInventoryBalanceRow_(balanceSheet, balanceHeaders, itemType, itemId, location);
    if (existing && existing.duplicate) throw new Error('Duplicate inventory balance rows exist for this item and location.');
    balanceRow = existing ? existing.row : 0;
    let existingBalanceRowValues = null;
    if (balanceRow) {
      existingBalanceRowValues = balanceSheet.getRange(balanceRow, 1, 1, balanceSheet.getLastColumn()).getValues()[0];
    }
    const oldBalance = existingBalanceRowValues
      ? Number(existingBalanceRowValues[balanceHeaders.Quantity - 1]) || 0
      : 0;
    const oldReserved = existingBalanceRowValues && balanceHeaders.Reserved_Quantity
      ? Number(existingBalanceRowValues[balanceHeaders.Reserved_Quantity - 1]) || 0
      : 0;
    const delta = quantity * direction;
    const reservedDelta = transactionType === 'SALE_RESERVATION' ? quantity
      : transactionType === 'DISPATCH' ? -quantity
        : 0;
    const nextBalance = oldBalance + delta;
    const nextReserved = oldReserved + reservedDelta;
    if (nextBalance < 0) throw new Error('Insufficient stock at ' + location + '. Available: ' + oldBalance + '.');
    if (nextReserved < 0) throw new Error('Insufficient reserved stock at ' + location + '. Reserved: ' + oldReserved + '.');

    const now = new Date();
    const transactionId = Utilities.getUuid();
    const actorEmployeeId = getEmployeeId_(identity.email);
    const transaction = {
      ID: transactionId,
      Created_At: now,
      Updated_At: now,
      Employee_ID: actorEmployeeId,
      Item_Type: itemType,
      Item_ID: itemId,
      Batch_ID: batchId,
      Location: location,
      Transaction_Type: transactionType,
      Quantity: quantity,
      Quantity_Delta: delta,
      Balance_After: nextBalance,
      Reserved_Delta: reservedDelta,
      Reserved_After: nextReserved,
      Source_Module: sourceModule,
      Source_ID: sourceId,
      Idempotency_Key: idempotencyKey,
      QC_Status: transactionType === 'QC_PASS' ? 'PASSED' : '',
    };

    if (balanceRow) {
      previousBalance = existingBalanceRowValues.slice();
      const balance = {};
      Object.keys(balanceHeaders).forEach(function (field) {
        balance[field] = existingBalanceRowValues[balanceHeaders[field] - 1];
      });
      balance.Quantity = nextBalance;
      if (balanceHeaders.Reserved_Quantity) balance.Reserved_Quantity = nextReserved;
      balance.Last_Transaction_ID = transactionId;
      balance.Status = 'ACTIVE';
      balance.Updated_At = now;
      balance.Employee_ID = actorEmployeeId;
      balanceSheet.getRange(balanceRow, 1, 1, Object.keys(balanceHeaders).length)
        .setValues([Object.keys(balanceHeaders).map(function (field) {
          return balance[field] === undefined || balance[field] === null ? '' : balance[field];
        })]);
    } else {
      const newBalance = {
        ID: Utilities.getUuid(),
        Created_At: now,
        Updated_At: now,
        Employee_ID: actorEmployeeId,
        Item_Type: itemType,
        Item_ID: itemId,
        Location: location,
        Quantity: nextBalance,
        Reserved_Quantity: nextReserved,
        Last_Transaction_ID: transactionId,
        Status: 'ACTIVE',
      };
      balanceSheet.appendRow(Object.keys(balanceHeaders).map(function (field) { return newBalance[field] || ''; }));
      balanceRow = balanceSheet.getLastRow();
      newBalanceCreated = true;
    }
    ledger.appendRow(Object.keys(ledgerHeaders).map(function (field) {
      return transaction[field] === undefined ? '' : safeSheetValue_(transaction[field]);
    }));
    ledgerRow = ledger.getLastRow();
    bumpDataRevision_('Inventory');
    bumpDataRevision_('Inventory_Transactions');
    appendAuditLog_(identity.email, 'INVENTORY_' + transactionType, 'Inventory_Transactions', transactionId, null, transaction);
    return { transaction: serializeRecord_(transaction), balance: nextBalance };
  } catch (error) {
    if (ledgerRow) ledger.deleteRow(ledgerRow);
    if (balanceRow && previousBalance) {
      balanceSheet.getRange(balanceRow, 1, 1, previousBalance.length).setValues([previousBalance]);
    } else if (balanceRow && newBalanceCreated) {
      balanceSheet.deleteRow(balanceRow);
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function validateMovementSource_(transactionType, itemType, sourceModule, sourceId, itemId, quantity, batchId, location) {
  if (transactionType === 'QC_PASS') {
    if (itemType !== 'PRODUCT' || sourceModule !== 'QC_Inspections' || !sourceId) {
      throw new Error('QC_PASS stock must reference an inspection record.');
    }
    const inspection = readRecordInternal_('QC_Inspections', sourceId);
    if (!inspection) throw new Error('The QC inspection does not exist.');
    const result = String(inspection.Result).toUpperCase();
    if (result !== 'PASS' && result !== 'PARTIAL_PASS') throw new Error('Only QC-passed quantity can enter approved inventory.');
    if (String(inspection.Product_ID || '') !== itemId) throw new Error('The inspection product does not match the inventory item.');
    if (batchId && String(inspection.Batch_ID || '') !== batchId) throw new Error('The inspection batch does not match the inventory batch.');
    const alreadyReleased = sumQcReleasedQuantity_(sourceId);
    if (alreadyReleased + quantity > Number(inspection.Pass_Qty || 0)) {
      throw new Error('The stock release exceeds the QC-passed quantity.');
    }
    return;
  }

  if (transactionType === 'RECEIPT') {
    if (itemType !== 'RAW_MATERIAL' || sourceModule !== 'GRN' || !sourceId) {
      throw new Error('Raw material receipts must reference a GRN; finished products must pass QC first.');
    }
  } else if (transactionType === 'SALE_RESERVATION' || transactionType === 'DISPATCH') {
    if (itemType !== 'PRODUCT') throw new Error('Sales movements can only reserve or dispatch product stock.');
    if (ORDER_SHEETS.concat(['Sales_Orders']).indexOf(sourceModule) === -1 || !sourceId) {
      throw new Error('Sales movements must reference a D2C, marketplace, B2B, or sales order.');
    }
    if (transactionType === 'DISPATCH' && sumOrderReservedQuantity_(sourceModule, sourceId, itemId) < quantity) {
      throw new Error('Dispatch quantity exceeds the stock reserved for this order.');
    }
  } else if (transactionType === 'RETURN_RESALE') {
    if (sourceModule !== 'Returns' || !sourceId) throw new Error('Return stock must reference a return record.');
    const returnRecord = readRecordInternal_('Returns', sourceId);
    if (!returnRecord || String(returnRecord.Status || '').toUpperCase() !== 'RESELLABLE') {
      throw new Error('Only inspected, resellable returns can be added back to available stock.');
    }
  } else if (transactionType === 'TRANSFER_IN' || transactionType === 'TRANSFER_OUT') {
    if (sourceModule !== 'Stock_Transfers' || !sourceId) throw new Error('Transfer movements must reference a stock transfer.');
    const transfer = readRecordInternal_('Stock_Transfers', sourceId);
    if (!transfer) throw new Error('The linked stock transfer does not exist.');
    if (String(transfer.Item_ID || '') !== itemId
      || String(transfer.Item_Type || '').toUpperCase() !== itemType
      || Number(transfer.Quantity) !== quantity) {
      throw new Error('Movement item and quantity must match the linked stock transfer.');
    }
    if (transactionType === 'TRANSFER_OUT') {
      if (String(transfer.From_Location || '') !== location) {
        throw new Error('Transfer-out location does not match the stock transfer source.');
      }
      if (sumTransferQuantity_(sourceId, 'TRANSFER_OUT') + quantity > Number(transfer.Quantity)) {
        throw new Error('Transfer-out quantity exceeds the stock transfer quantity.');
      }
    } else {
      if (String(transfer.To_Location || '') !== location) {
        throw new Error('Transfer-in location does not match the stock transfer destination.');
      }
      const alreadyOut = sumTransferQuantity_(sourceId, 'TRANSFER_OUT');
      const alreadyIn = sumTransferQuantity_(sourceId, 'TRANSFER_IN');
      if (alreadyOut - alreadyIn < quantity) {
        throw new Error('Transfer-in cannot exceed the quantity moved out of the source location.');
      }
    }
  }

  if (sourceModule && sourceId) requireRecordExists_(normalizeModuleName_(sourceModule), sourceId);
  if (transactionType === 'QC_PASS' && quantity <= 0) throw new Error('QC-passed quantity must be positive.');
}

function readRecordInternal_(sheetName, recordId) {
  const sheet = getDataSheet_(sheetName);
  const row = findRowById_(sheet, recordId);
  return row ? getRowObject_(sheet, row, getHeaderMap_(sheet)) : null;
}

function sumQcReleasedQuantity_(inspectionId) {
  const sheet = getDataSheet_('Inventory_Transactions');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return 0;
  const matches = sheet.getRange(2, headers.Source_ID, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(inspectionId))
    .matchEntireCell(true)
    .findAll();
  return matches.reduce(function (sum, match) {
    const row = sheet.getRange(match.getRow(), 1, 1, sheet.getLastColumn()).getValues()[0];
    return row[headers.Source_Module - 1] === 'QC_Inspections' && row[headers.Transaction_Type - 1] === 'QC_PASS'
      ? sum + (Number(row[headers.Quantity - 1]) || 0)
      : sum;
  }, 0);
}

function readTransactionRowsForSourceId_(sheet, headers, sourceId) {
  if (sheet.getLastRow() < 2) return [];
  const sourceRange = sheet.getRange(2, headers.Source_ID, sheet.getLastRow() - 1, 1);
  if (typeof sourceRange.createTextFinder === 'function') {
    const rowNumbers = sourceRange
      .createTextFinder(String(sourceId))
      .matchEntireCell(true)
      .findAll()
      .map(function (match) { return match.getRow(); })
      .sort(function (a, b) { return a - b; });
    if (!rowNumbers.length) return [];
    if (typeof readRowsByIndexes_ === 'function') {
      return readRowsByIndexes_(sheet, rowNumbers, headers);
    }
    return rowNumbers.map(function (rowNumber) {
      return sheet.getRange(rowNumber, 1, 1, sheet.getLastColumn()).getValues()[0];
    });
  }
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
}

function sumOrderReservedQuantity_(sourceModule, sourceId, itemId) {
  const sheet = getDataSheet_('Inventory_Transactions');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return 0;
  const rows = readTransactionRowsForSourceId_(sheet, headers, sourceId);
  return rows.reduce(function (sum, row) {
    if (String(row[headers.Source_Module - 1]) !== sourceModule
      || String(row[headers.Source_ID - 1]) !== sourceId
      || String(row[headers.Item_ID - 1]) !== itemId) return sum;
    const type = String(row[headers.Transaction_Type - 1]);
    const quantity = Number(row[headers.Quantity - 1]) || 0;
    if (type === 'SALE_RESERVATION') return sum + quantity;
    if (type === 'DISPATCH') return sum - quantity;
    return sum;
  }, 0);
}

function sumTransferQuantity_(transferId, transactionType) {
  const sheet = getDataSheet_('Inventory_Transactions');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return 0;
  const rows = readTransactionRowsForSourceId_(sheet, headers, transferId);
  return rows.reduce(function (sum, row) {
    return String(row[headers.Source_Module - 1]) === 'Stock_Transfers'
      && String(row[headers.Source_ID - 1]) === transferId
      && String(row[headers.Transaction_Type - 1]) === transactionType
      ? sum + (Number(row[headers.Quantity - 1]) || 0)
      : sum;
  }, 0);
}

function findInventoryBalanceRow_(sheet, headers, itemType, itemId, location) {
  if (sheet.getLastRow() < 2) return null;
  const rowNumbers = sheet.getRange(2, headers.Item_ID, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(itemId))
    .matchEntireCell(true)
    .findAll()
    .map(function (match) { return match.getRow(); })
    .sort(function (a, b) { return a - b; });
  if (!rowNumbers.length) return null;
  const rowValues = (typeof readRowsByIndexes_ === 'function')
    ? readRowsByIndexes_(sheet, rowNumbers, headers)
    : rowNumbers.map(function (rowNumber) {
      return sheet.getRange(rowNumber, 1, 1, sheet.getLastColumn()).getValues()[0];
    });
  const matching = [];
  rowNumbers.forEach(function (rowNumber, index) {
    const values = rowValues[index];
    if (String(values[headers.Item_Type - 1]) === itemType
      && String(values[headers.Location - 1]) === location) {
      matching.push(rowNumber);
    }
  });
  if (matching.length > 1) return { duplicate: true };
  return matching.length ? { row: matching[0] } : null;
}

function findUniqueValueRow_(sheet, column, value) {
  if (!column || sheet.getLastRow() < 2) return 0;
  const match = sheet.getRange(2, column, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true)
    .findNext();
  return match ? match.getRow() : 0;
}

function releaseQcStock(qcInspectionId, location, idempotencyKey) {
  requireModuleAccess_('QC_Inspections', 'write');
  const inspection = readRecordInternal_('QC_Inspections', String(qcInspectionId || ''));
  if (!inspection) throw new Error('QC inspection was not found.');
  const result = String(inspection.Result || '').toUpperCase();
  if (result !== 'PASS' && result !== 'PARTIAL_PASS') {
    throw new Error('Only QC pass or partial-pass inspections can release stock.');
  }
  const passedQuantity = Number(inspection.Pass_Qty) || 0;
  if (passedQuantity <= 0) throw new Error('This inspection has no passed quantity to release.');
  const remainingQuantity = passedQuantity - sumQcReleasedQuantity_(String(qcInspectionId));
  if (remainingQuantity <= 0) throw new Error('All QC-passed quantity has already been released to inventory.');
  return postInventoryMovement({
    itemType: 'PRODUCT',
    itemId: String(inspection.Product_ID || ''),
    batchId: String(inspection.Batch_ID || ''),
    location: String(location || 'RAW_PRODUCTION'),
    transactionType: 'QC_PASS',
    quantity: remainingQuantity,
    sourceModule: 'QC_Inspections',
    sourceId: String(qcInspectionId),
    idempotencyKey: String(idempotencyKey || Utilities.getUuid()),
  });
}

function getBusinessAlerts() {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  const access = getPermissionSnapshot_(profile);
  const spreadsheet = getSpreadsheet_();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return computeBusinessAlerts_(spreadsheet, access, today);
}

function computeBusinessAlerts_(spreadsheet, access, today) {
  const canRead = function (moduleName) { return access && Array.isArray(access.read) && access.read.indexOf(moduleName) !== -1; };
  const alerts = {
    lowStockCount: null,
    lowStockItems: [],
    pendingOrdersCount: null,
    pendingDispatchCount: null,
    pendingProductionCount: null,
    activeBundlesCount: null,
    machineAlertsCount: null,
    machineAlerts: [],
    estimatedStockValue: null,
  };

  // Ledger-backed balances map (used for both low-stock and valuation)
  let balanceByKey = null;
  if (canRead('Inventory')) {
    const invSheet = spreadsheet.getSheetByName('Inventory');
    if (invSheet && invSheet.getLastRow() > 1) {
      const invHeaders = getHeaderMap_(invSheet);
      if (invHeaders.Item_Type && invHeaders.Item_ID && invHeaders.Quantity) {
        balanceByKey = {};
        readSheetRowsMemo_(invSheet, 'Inventory').forEach(function (row) {
          const key = String(row[invHeaders.Item_Type - 1] || '').toUpperCase() + ':' + String(row[invHeaders.Item_ID - 1] || '');
          balanceByKey[key] = (balanceByKey[key] || 0) + (Number(row[invHeaders.Quantity - 1]) || 0);
        });
      }
    } else if (invSheet) {
      balanceByKey = {};
    }
  }

  let totalValue = 0;
  let hasValuationSource = false;

  if (canRead('Raw_Materials') && balanceByKey !== null) {
    const matSheet = spreadsheet.getSheetByName('Raw_Materials');
    if (matSheet && matSheet.getLastRow() > 1) {
      const matHeaders = getHeaderMap_(matSheet);
      const lowItems = [];
      matSheet.getRange(2, 1, matSheet.getLastRow() - 1, matSheet.getLastColumn()).getValues().forEach(function (row) {
        const status = matHeaders.Status ? String(row[matHeaders.Status - 1] || '').toUpperCase() : 'ACTIVE';
        if (status === 'INACTIVE' || status === 'ARCHIVED') return;
        const id = String(row[matHeaders.ID - 1] || '');
        const qty = balanceByKey['RAW_MATERIAL:' + id] || 0;
        const reorder = matHeaders.Reorder_Level ? Number(row[matHeaders.Reorder_Level - 1]) : NaN;
        if (isFinite(reorder) && reorder > 0 && qty <= reorder) {
          lowItems.push({
            id: id,
            code: matHeaders.Material_Code ? String(row[matHeaders.Material_Code - 1] || '') : '',
            name: matHeaders.Material_Name ? String(row[matHeaders.Material_Name - 1] || id) : id,
            available: qty,
            reorderLevel: reorder,
            unit: matHeaders.Unit ? String(row[matHeaders.Unit - 1] || '') : '',
          });
        }
        if (matHeaders.Unit_Cost) {
          const unitCost = Number(row[matHeaders.Unit_Cost - 1]);
          if (isFinite(unitCost) && unitCost > 0 && qty > 0) {
            totalValue += qty * unitCost;
            hasValuationSource = true;
          }
        }
      });
      alerts.lowStockCount = lowItems.length;
      alerts.lowStockItems = lowItems.slice(0, 10);
    } else if (matSheet) {
      alerts.lowStockCount = 0;
    }
  }

  if (canRead('Products') && balanceByKey !== null) {
    const prodSheet = spreadsheet.getSheetByName('Products');
    if (prodSheet && prodSheet.getLastRow() > 1) {
      const prodHeaders = getHeaderMap_(prodSheet);
      if (prodHeaders.Cost_Price) {
        readSheetRowsMemo_(prodSheet, 'Products').forEach(function (row) {
          const id = String(row[prodHeaders.ID - 1] || '');
          const qty = balanceByKey['PRODUCT:' + id] || 0;
          const cost = Number(row[prodHeaders.Cost_Price - 1]);
          if (isFinite(cost) && cost > 0 && qty > 0) {
            totalValue += qty * cost;
            hasValuationSource = true;
          }
        });
      }
    }
  }
  if (hasValuationSource) alerts.estimatedStockValue = Math.round(totalValue * 100) / 100;

  // Pending orders across readable order tabs
  const readableOrderTabs = ORDER_SHEETS.filter(canRead);
  if (readableOrderTabs.length) {
    let pendingOrders = 0;
    readableOrderTabs.forEach(function (tabName) {
      const sheet = spreadsheet.getSheetByName(tabName);
      if (!sheet || sheet.getLastRow() < 2) return;
      const headers = getHeaderMap_(sheet);
      if (!headers.Status) return;
      sheet.getRange(2, headers.Status, sheet.getLastRow() - 1, 1).getValues().forEach(function (row) {
        const status = String(row[0] || '').trim().toUpperCase();
        if (['DELIVERED', 'COMPLETED', 'FULFILLED', 'CANCELLED', 'CLOSED', 'RETURNED', 'DISPATCHED', 'SHIPPED'].indexOf(status) === -1) {
          pendingOrders += 1;
        }
      });
    });
    alerts.pendingOrdersCount = pendingOrders;
  }

  // Pending dispatch
  if (canRead('Dispatch')) {
    const dispatchSheet = spreadsheet.getSheetByName('Dispatch');
    if (dispatchSheet) {
      let pendingDispatch = 0;
      if (dispatchSheet.getLastRow() > 1) {
        const dHeaders = getHeaderMap_(dispatchSheet);
        dispatchSheet.getRange(2, 1, dispatchSheet.getLastRow() - 1, dispatchSheet.getLastColumn()).getValues().forEach(function (row) {
          const status = dHeaders.Status ? String(row[dHeaders.Status - 1] || '').toUpperCase() : '';
          const pendingQty = dHeaders.Pending_Qty ? Number(row[dHeaders.Pending_Qty - 1]) || 0 : 0;
          if (pendingQty > 0 || ['PENDING', 'READY', 'PACKED', 'PARTIAL', 'HOLD'].indexOf(status) !== -1) {
            pendingDispatch += 1;
          }
        });
      }
      alerts.pendingDispatchCount = pendingDispatch;
    }
  }

  // Pending production batches
  if (canRead('Production_Batches')) {
    const batchSheet = spreadsheet.getSheetByName('Production_Batches');
    if (batchSheet) {
      let pendingBatches = 0;
      if (batchSheet.getLastRow() > 1) {
        const bHeaders = getHeaderMap_(batchSheet);
        readSheetRowsMemo_(batchSheet, 'Production_Batches').forEach(function (row) {
          const status = bHeaders.Status ? String(row[bHeaders.Status - 1] || '').toUpperCase() : '';
          const target = bHeaders.Target_Qty ? Number(row[bHeaders.Target_Qty - 1]) || 0 : 0;
          const actual = bHeaders.Actual_Qty ? Number(row[bHeaders.Actual_Qty - 1]) || 0 : 0;
          if (['COMPLETED', 'CANCELLED', 'CLOSED'].indexOf(status) === -1 && (target === 0 || actual < target)) {
            pendingBatches += 1;
          }
        });
      }
      alerts.pendingProductionCount = pendingBatches;
    }
  }

  // Active production bundles
  if (canRead('Production_Bundles')) {
    const bundleSheet = spreadsheet.getSheetByName('Production_Bundles');
    if (bundleSheet) {
      let activeBundles = 0;
      if (bundleSheet.getLastRow() > 1) {
        const bnHeaders = getHeaderMap_(bundleSheet);
        bundleSheet.getRange(2, 1, bundleSheet.getLastRow() - 1, bundleSheet.getLastColumn()).getValues().forEach(function (row) {
          const status = bnHeaders.Status ? String(row[bnHeaders.Status - 1] || '').toUpperCase() : '';
          const pendingQty = bnHeaders.Pending_Qty ? Number(row[bnHeaders.Pending_Qty - 1]) || 0 : 0;
          if (['COMPLETED', 'CANCELLED', 'CLOSED'].indexOf(status) === -1 || pendingQty > 0) {
            activeBundles += 1;
          }
        });
      }
      alerts.activeBundlesCount = activeBundles;
    }
  }

  // Machine maintenance & downtime alerts
  if (canRead('Machines')) {
    const mSheet = spreadsheet.getSheetByName('Machines');
    if (mSheet) {
      const mAlerts = [];
      if (mSheet.getLastRow() > 1) {
        const mHeaders = getHeaderMap_(mSheet);
        readSheetRowsMemo_(mSheet, 'Machines').forEach(function (row) {
          const status = mHeaders.Status ? String(row[mHeaders.Status - 1] || '').toUpperCase() : '';
          const nextMaintRaw = mHeaders.Next_Maintenance_Date ? row[mHeaders.Next_Maintenance_Date - 1] : '';
          const nextMaint = nextMaintRaw instanceof Date
            ? Utilities.formatDate(nextMaintRaw, Session.getScriptTimeZone(), 'yyyy-MM-dd')
            : String(nextMaintRaw || '').substring(0, 10);
          const isDown = ['MAINTENANCE', 'DOWN', 'BREAKDOWN', 'REPAIR', 'OUT_OF_SERVICE'].indexOf(status) !== -1;
          const isOverdue = Boolean(nextMaint && /^\d{4}-\d{2}-\d{2}$/.test(nextMaint) && nextMaint <= today);
          if (isDown || isOverdue) {
            mAlerts.push({
              id: String(row[mHeaders.ID - 1] || ''),
              code: mHeaders.Machine_Code ? String(row[mHeaders.Machine_Code - 1] || '') : '',
              name: mHeaders.Machine_Name ? String(row[mHeaders.Machine_Name - 1] || '') : '',
              reason: isDown ? status : 'MAINTENANCE_DUE',
              dueDate: isOverdue ? nextMaint : '',
            });
          }
        });
      }
      alerts.machineAlertsCount = mAlerts.length;
      alerts.machineAlerts = mAlerts.slice(0, 10);
    }
  }

  return alerts;
}

function getWorkerEarningsReport(startDate, endDate) {
  requireModuleAccess_('Production_Entries', 'read');
  const start = String(startDate || '').trim();
  const end = String(endDate || '').trim();
  if (start) validateCalendarDate_(start, 'Period_Start');
  if (end) validateCalendarDate_(end, 'Period_End');
  if (start && end && start > end) throw new Error('Period_Start must be on or before Period_End.');

  const spreadsheet = getSpreadsheet_();
  const entrySheet = getDashboardSheet_(spreadsheet, 'Production_Entries');
  const entryHeaders = getHeaderMap_(entrySheet);
  const entryRows = entrySheet.getLastRow() > 1
    ? entrySheet.getRange(2, 1, entrySheet.getLastRow() - 1, entrySheet.getLastColumn()).getValues()
    : [];

  const productSheet = spreadsheet.getSheetByName('Products');
  const productsById = {};
  if (productSheet && productSheet.getLastRow() > 1) {
    const pHeaders = getHeaderMap_(productSheet);
    productSheet.getRange(2, 1, productSheet.getLastRow() - 1, productSheet.getLastColumn()).getValues().forEach(function (row) {
      productsById[String(row[pHeaders.ID - 1] || '')] = {
        sku: pHeaders.SKU ? String(row[pHeaders.SKU - 1] || '') : '',
        name: pHeaders.Product_Name ? String(row[pHeaders.Product_Name - 1] || '') : '',
      };
    });
  }

  const rateSheet = spreadsheet.getSheetByName('Piece_Rates');
  const rateRows = [];
  if (rateSheet && rateSheet.getLastRow() > 1) {
    const rHeaders = getHeaderMap_(rateSheet);
    rateSheet.getRange(2, 1, rateSheet.getLastRow() - 1, rateSheet.getLastColumn()).getValues().forEach(function (row) {
      if (rHeaders.Status && String(row[rHeaders.Status - 1] || '').toUpperCase() !== 'ACTIVE') return;
      const rate = rHeaders.Rate_Per_Piece ? Number(row[rHeaders.Rate_Per_Piece - 1]) : NaN;
      if (!isFinite(rate) || rate < 0) return;
      const effectiveRaw = rHeaders.Effective_From ? row[rHeaders.Effective_From - 1] : '';
      const effectiveKey = effectiveRaw instanceof Date && !isNaN(effectiveRaw.getTime())
        ? Utilities.formatDate(effectiveRaw, Session.getScriptTimeZone(), 'yyyy-MM-dd')
        : String(effectiveRaw || '').substring(0, 10);
      rateRows.push({
        productId: rHeaders.Product_ID ? String(row[rHeaders.Product_ID - 1] || '') : '',
        operation: rHeaders.Operation ? String(row[rHeaders.Operation - 1] || '').trim().toLowerCase() : '',
        rate: rate,
        effectiveKey: effectiveKey,
      });
    });
  }

  const findRate = function (productId, operation, entryDate) {
    const opKey = String(operation || '').trim().toLowerCase();
    let best = null;
    rateRows.forEach(function (item) {
      if (item.productId !== productId) return;
      if (item.operation && item.operation !== opKey) return;
      if (item.effectiveKey && entryDate && item.effectiveKey > entryDate) return;
      const score = (item.operation === opKey && opKey ? 2 : 0) + (item.effectiveKey ? 1 : 0);
      if (!best || score > best.score || (score === best.score && item.effectiveKey > best.effectiveKey)) {
        best = { rate: item.rate, score: score, effectiveKey: item.effectiveKey };
      }
    });
    return best ? best.rate : null;
  };

  const workers = {};
  let totalPieces = 0;
  let totalEarned = 0;
  let entryCount = 0;
  let unratedCount = 0;

  entryRows.forEach(function (row) {
    const dateVal = entryHeaders.Entry_Date ? row[entryHeaders.Entry_Date - 1] : '';
    const dateKey = dateVal instanceof Date && !isNaN(dateVal.getTime())
      ? Utilities.formatDate(dateVal, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(dateVal || '').substring(0, 10);
    if (!dateKey || (start && dateKey < start) || (end && dateKey > end)) return;
    const operator = entryHeaders.Operator_Name
      ? String(row[entryHeaders.Operator_Name - 1] || '').trim() || 'Unassigned'
      : 'Unassigned';
    const productId = entryHeaders.Product_ID ? String(row[entryHeaders.Product_ID - 1] || '') : '';
    const operation = entryHeaders.Operation ? String(row[entryHeaders.Operation - 1] || '').trim() : '';
    const qty = entryHeaders.Quantity ? Number(row[entryHeaders.Quantity - 1]) || 0 : 0;
    if (qty <= 0) return;

    const savedEarned = entryHeaders.Earned_Amount && row[entryHeaders.Earned_Amount - 1] !== ''
      ? Number(row[entryHeaders.Earned_Amount - 1])
      : NaN;
    const savedRate = entryHeaders.Piece_Rate_Applied && row[entryHeaders.Piece_Rate_Applied - 1] !== ''
      ? Number(row[entryHeaders.Piece_Rate_Applied - 1])
      : NaN;
    const rate = isFinite(savedRate) && savedRate >= 0 ? savedRate : findRate(productId, operation, dateKey);
    const earned = isFinite(savedEarned) && savedEarned >= 0
      ? savedEarned
      : (rate !== null ? Math.round(qty * rate * 100) / 100 : null);

    if (!workers[operator]) {
      workers[operator] = {
        operatorName: operator,
        pieces: 0,
        entries: 0,
        earned: 0,
        unratedEntries: 0,
        lastWorkDate: dateKey,
      };
    }
    workers[operator].pieces += qty;
    workers[operator].entries += 1;
    if (earned === null) {
      workers[operator].unratedEntries += 1;
      unratedCount += 1;
    } else {
      workers[operator].earned += earned;
      totalEarned += earned;
    }
    if (dateKey > workers[operator].lastWorkDate) workers[operator].lastWorkDate = dateKey;
    totalPieces += qty;
    entryCount += 1;
  });

  return {
    startDate: start,
    endDate: end,
    entryCount: entryCount,
    totalPieces: Math.round(totalPieces * 100) / 100,
    totalEarned: Math.round(totalEarned * 100) / 100,
    unratedEntries: unratedCount,
    pieceRatesConfigured: Boolean(rateSheet),
    workers: Object.keys(workers).map(function (name) {
      const w = workers[name];
      return {
        operatorName: w.operatorName,
        pieces: Math.round(w.pieces * 100) / 100,
        entries: w.entries,
        earned: Math.round(w.earned * 100) / 100,
        unratedEntries: w.unratedEntries,
        lastWorkDate: w.lastWorkDate,
      };
    }).sort(function (a, b) {
      return b.earned - a.earned || b.pieces - a.pieces || a.operatorName.localeCompare(b.operatorName);
    }),
  };
}

function getGstSummary(month) {
  const monthKey = String(month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)) {
    throw new Error('Select a valid accounting month in YYYY-MM format.');
  }
  const profile = getRoleProfile_(getIdentity_());
  if (profile.role !== 'ADMIN') {
    throw new Error('GST summary reports are available to administrators only.');
  }
  const spreadsheet = getSpreadsheet_();
  const recognizedOrderKeys = {};
  const recognizedStatuses = ['DELIVERED', 'COMPLETED', 'FULFILLED'];
  ORDER_SHEETS.forEach(function (moduleName) {
    const sheet = spreadsheet.getSheetByName(moduleName);
    if (!sheet || sheet.getLastRow() < 2) return;
    const headers = getHeaderMap_(sheet);
    if (!headers.ID || !headers.Order_Date || !headers.Status) return;
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues().forEach(function (row) {
      const dateKey = getAccountingDateKey_(row[headers.Order_Date - 1]);
      const status = String(row[headers.Status - 1] || '').trim().toUpperCase();
      if (dateKey.substring(0, 7) === monthKey && recognizedStatuses.indexOf(status) !== -1) {
        recognizedOrderKeys[moduleName + ':' + String(row[headers.ID - 1] || '')] = true;
      }
    });
  });

  let outputGst = 0;
  let taxableSales = 0;
  const lineSheet = spreadsheet.getSheetByName('Sales_Order_Items');
  if (lineSheet && lineSheet.getLastRow() > 1) {
    const headers = getHeaderMap_(lineSheet);
    if (headers.Order_Module && headers.Order_ID && headers.Tax_Amount) {
      lineSheet.getRange(2, 1, lineSheet.getLastRow() - 1, lineSheet.getLastColumn()).getValues().forEach(function (row) {
        const key = String(row[headers.Order_Module - 1] || '') + ':' + String(row[headers.Order_ID - 1] || '');
        if (!recognizedOrderKeys[key]) return;
        const tax = Number(row[headers.Tax_Amount - 1]) || 0;
        const qty = headers.Quantity ? Number(row[headers.Quantity - 1]) || 0 : 0;
        const price = headers.Unit_Sale_Price ? Number(row[headers.Unit_Sale_Price - 1]) || 0 : 0;
        const disc = headers.Discount_Amount ? Number(row[headers.Discount_Amount - 1]) || 0 : 0;
        const refund = headers.Refund_Amount ? Number(row[headers.Refund_Amount - 1]) || 0 : 0;
        outputGst += Math.max(0, tax);
        taxableSales += Math.max(0, qty * price - disc - refund - tax);
      });
    }
  }

  let inputGst = 0;
  let pendingPayables = 0;
  let purchaseTotal = 0;
  const poSheet = spreadsheet.getSheetByName('Purchase_Orders');
  if (poSheet && poSheet.getLastRow() > 1) {
    const poHeaders = getHeaderMap_(poSheet);
    poSheet.getRange(2, 1, poSheet.getLastRow() - 1, poSheet.getLastColumn()).getValues().forEach(function (row) {
      const status = poHeaders.Status ? String(row[poHeaders.Status - 1] || '').toUpperCase() : '';
      if (status === 'CANCELLED') return;
      const total = poHeaders.Total_Amount ? Number(row[poHeaders.Total_Amount - 1]) || 0 : 0;
      const paid = poHeaders.Paid_Amount ? Number(row[poHeaders.Paid_Amount - 1]) || 0 : 0;
      const payStatus = poHeaders.Payment_Status ? String(row[poHeaders.Payment_Status - 1] || '').toUpperCase() : '';
      if (payStatus !== 'PAID' && total > paid) {
        pendingPayables += total - paid;
      }
      const orderDate = poHeaders.Order_Date ? getAccountingDateKey_(row[poHeaders.Order_Date - 1]) : '';
      if (orderDate.substring(0, 7) !== monthKey) return;
      purchaseTotal += total;
      if (poHeaders.Tax_Amount) inputGst += Math.max(0, Number(row[poHeaders.Tax_Amount - 1]) || 0);
    });
  }

  return {
    month: monthKey,
    taxableSales: Math.round(taxableSales * 100) / 100,
    outputGst: Math.round(outputGst * 100) / 100,
    inputGst: Math.round(inputGst * 100) / 100,
    netGstPayable: Math.round((outputGst - inputGst) * 100) / 100,
    purchaseTotal: Math.round(purchaseTotal * 100) / 100,
    pendingPayables: Math.round(pendingPayables * 100) / 100,
  };
}

function lookupBundleByCode(bundleCode) {
  requireModuleAccess_('Production_Bundles', 'read');
  const raw = String(bundleCode || '').trim();
  if (!raw) throw new Error('Enter or scan a bundle code or QR payload.');
  const normalizedCode = raw.replace(/^MLX-BUNDLE:/i, '').trim();
  const sheet = getDataSheet_('Production_Bundles');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return null;

  const findInColumn = function (col, needle) {
    if (!col) return 0;
    const range = sheet.getRange(2, col, sheet.getLastRow() - 1, 1);
    if (typeof range.createTextFinder === 'function') {
      const match = range.createTextFinder(needle).matchEntireCell(true).matchCase(false).findNext();
      return match ? match.getRow() : 0;
    }
    const vals = range.getValues();
    for (let i = 0; i < vals.length; i += 1) {
      if (String(vals[i][0] || '').trim().toLowerCase() === needle.toLowerCase()) return i + 2;
    }
    return 0;
  };

  let rowNum = findInColumn(headers.Bundle_Code, normalizedCode);
  if (!rowNum) rowNum = findInColumn(headers.QR_Payload, raw);
  if (!rowNum) return null;
  const bundle = serializeRecord_(getRowObject_(sheet, rowNum, headers));

  const spreadsheet = getSpreadsheet_();
  let productName = '';
  let productSku = '';
  if (bundle.Product_ID) {
    const products = readLookupRows_(spreadsheet, 'Products', ['SKU', 'Product_Name']);
    if (products[String(bundle.Product_ID)]) {
      productName = String(products[String(bundle.Product_ID)].Product_Name || '');
      productSku = String(products[String(bundle.Product_ID)].SKU || '');
    }
  }
  let machineName = '';
  if (bundle.Machine_ID) {
    const machines = readLookupRows_(spreadsheet, 'Machines', ['Machine_Code', 'Machine_Name']);
    if (machines[String(bundle.Machine_ID)]) {
      machineName = String(machines[String(bundle.Machine_ID)].Machine_Name || machines[String(bundle.Machine_ID)].Machine_Code || '');
    }
  }
  let workerName = '';
  if (bundle.Worker_ID) {
    const workers = readLookupRows_(spreadsheet, 'Employees', ['Employee_Code', 'Employee_Name']);
    if (workers[String(bundle.Worker_ID)]) {
      workerName = String(workers[String(bundle.Worker_ID)].Employee_Name || workers[String(bundle.Worker_ID)].Employee_Code || '');
    }
  }
  return {
    bundle: bundle,
    productName: productName,
    productSku: productSku,
    machineName: machineName,
    workerName: workerName,
  };
}

const REFERENCE_OPTION_SPECS_ = {
  Roles: { fields: ['Role_Name', 'Status'], label: 'Role_Name', secondary: [] },
  Product_Categories: { fields: ['Category_Name', 'Status'], label: 'Category_Name', secondary: [] },
  Products: { fields: ['SKU', 'Product_Name', 'Status'], label: 'Product_Name', secondary: ['SKU'] },
  Suppliers: { fields: ['Supplier_Code', 'Supplier_Name', 'Status'], label: 'Supplier_Name', secondary: ['Supplier_Code'] },
  Purchase_Orders: { fields: ['PO_Number', 'Order_Date', 'Status'], label: 'PO_Number', secondary: ['Order_Date', 'Status'] },
  Production_Plans: { fields: ['Plan_Number', 'Due_Date', 'Status'], label: 'Plan_Number', secondary: ['Due_Date', 'Status'] },
  Production_Batches: { fields: ['Batch_Number', 'Department', 'Status'], label: 'Batch_Number', secondary: ['Department', 'Status'] },
  Production_Bundles: { fields: ['Bundle_Code', 'Lot_Number', 'Status'], label: 'Bundle_Code', secondary: ['Lot_Number', 'Status'] },
  Raw_Materials: { fields: ['Material_Code', 'Material_Name', 'Status'], label: 'Material_Name', secondary: ['Material_Code'] },
  QC_Inspections: { fields: ['Result', 'Inspection_Date', 'QC_Approval_Status'], label: 'Result', secondary: ['Inspection_Date', 'QC_Approval_Status'] },
  Leads: { fields: ['Lead_Name', 'Source', 'Status'], label: 'Lead_Name', secondary: ['Source', 'Status'] },
  Employees: { fields: ['Employee_Code', 'Employee_Name', 'Department', 'Status'], label: 'Employee_Name', secondary: ['Employee_Code', 'Department'] },
  Machines: { fields: ['Machine_Code', 'Machine_Name', 'Department', 'Status'], label: 'Machine_Name', secondary: ['Machine_Code', 'Department'] },
  Customers: { fields: ['Customer_Code', 'Customer_Name', 'Customer_Type'], label: 'Customer_Name', secondary: ['Customer_Code', 'Customer_Type'] },
  D2C_Orders: { fields: ['Order_Number', 'Order_Date', 'Status'], label: 'Order_Number', secondary: ['Order_Date', 'Status'] },
  Marketplace_Orders: { fields: ['Order_Number', 'Order_Date', 'Status'], label: 'Order_Number', secondary: ['Order_Date', 'Status'] },
  B2B_Orders: { fields: ['Order_Number', 'Order_Date', 'Status'], label: 'Order_Number', secondary: ['Order_Date', 'Status'] },
  Sales_Orders: { fields: ['Order_Number', 'Order_Date', 'Status'], label: 'Order_Number', secondary: ['Order_Date', 'Status'] },
};

const ORDER_REFERENCE_MODULES_ = ['D2C_Orders', 'Marketplace_Orders', 'B2B_Orders', 'Sales_Orders'];

function readCachedReferenceOptions_(spreadsheet, targetSheet) {
  const spec = REFERENCE_OPTION_SPECS_[targetSheet];
  if (!spec) return [];
  const cache = typeof CacheService !== 'undefined' && CacheService.getScriptCache ? CacheService.getScriptCache() : null;
  const rev = typeof getDataRevision_ === 'function' ? getDataRevision_(targetSheet) : '0';
  const cacheKey = 'erp-ref:' + targetSheet + ':' + rev;
  if (cache) {
    try {
      const cached = cache.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (_ignored) {}
  }

  const sheet = spreadsheet.getSheetByName(targetSheet);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const rows = readLookupRows_(spreadsheet, targetSheet, spec.fields);
  const options = Object.keys(rows).map(function (id) {
    const rec = rows[id];
    const primary = String(rec[spec.label] || '').trim();
    const parts = spec.secondary.map(function (field) {
      const val = rec[field];
      if (val === undefined || val === null || val === '') return '';
      if (typeof getAccountingDateKey_ === 'function' && /date/i.test(field)) {
        return getAccountingDateKey_(val) || String(val).trim();
      }
      return String(val).trim();
    }).filter(Boolean);
    return {
      id: id,
      label: primary || parts[0] || id,
      secondary: primary ? parts.join(' · ') : parts.slice(1).join(' · '),
      status: String(rec.Status || '').trim().toUpperCase(),
    };
  }).filter(function (option) {
    return Boolean(option.id && option.label);
  }).sort(function (left, right) {
    const leftInactive = left.status === 'INACTIVE' || left.status === 'CANCELLED' || left.status === 'ARCHIVED' ? 1 : 0;
    const rightInactive = right.status === 'INACTIVE' || right.status === 'CANCELLED' || right.status === 'ARCHIVED' ? 1 : 0;
    if (leftInactive !== rightInactive) return leftInactive - rightInactive;
    return left.label.localeCompare(right.label);
  });

  if (cache) {
    try {
      const serialized = JSON.stringify(options);
      if (serialized.length < 95000) cache.put(cacheKey, serialized, 60);
    } catch (_ignored) {}
  }
  return options;
}

function getModuleReferenceOptions(moduleName) {
  const name = String(moduleName || '').trim();
  const schema = DATA_SCHEMAS[name];
  if (!schema) throw new Error('Unknown ERP module: ' + name);

  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  const canAccess = permissions.read.indexOf(name) !== -1
    || permissions.create.indexOf(name) !== -1
    || permissions.update.indexOf(name) !== -1;
  if (!canAccess) throw new Error('You do not have permission to access options for ' + name + '.');

  const spreadsheet = getSpreadsheet_();
  const byField = {};
  const loadedBySheet = {};
  const getTargetOptions = function (targetSheet) {
    if (!loadedBySheet[targetSheet]) {
      loadedBySheet[targetSheet] = readCachedReferenceOptions_(spreadsheet, targetSheet);
    }
    return loadedBySheet[targetSheet];
  };

  const privilegedTargets = { Roles: true };
  schema.forEach(function (field) {
    if (field === 'Product_ID' || field === 'File_Metadata_ID') return;
    if (name === 'Products' && field === 'Category_ID') return;
    if (name === 'Sales_Order_Items' && field === 'Order_ID') return;
    const targets = RELATED_ID_FIELDS[field];
    if (!targets || !targets.length) return;
    const targetSheet = targets[0];
    if (!REFERENCE_OPTION_SPECS_[targetSheet]) return;
    if (privilegedTargets[targetSheet] && profile.role !== 'ADMIN' && permissions.read.indexOf(targetSheet) === -1) return;
    byField[field] = getTargetOptions(targetSheet);
  });

  const ordersByModule = {};
  if ((name === 'Dispatch' || name === 'Returns') && schema.indexOf('Order_ID') !== -1) {
    ORDER_REFERENCE_MODULES_.forEach(function (orderModule) {
      if (profile.role === 'ADMIN' || permissions.read.indexOf(orderModule) !== -1) {
        ordersByModule[orderModule] = getTargetOptions(orderModule);
      }
    });
  }

  const itemsByType = {};
  if ((name === 'Inventory' || name === 'Stock_Transfers') && schema.indexOf('Item_ID') !== -1) {
    itemsByType.PRODUCT = getTargetOptions('Products');
    itemsByType.RAW_MATERIAL = getTargetOptions('Raw_Materials');
  }

  return {
    fields: byField,
    ordersByModule: ordersByModule,
    itemsByType: itemsByType,
  };
}

const EMAIL_ALLOWED_MODULES_ = [
  'Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders',
  'D2C_Orders', 'Marketplace_Orders', 'Dispatch', 'Purchase_Orders',
];

function buildBrandedEmailHeader_(origin, subtitle, badge) {
  const safeOrigin = safeHttpsUrl_(origin).replace(/\/+$/, '');
  const logoHtml = safeOrigin
    ? '<img src="' + escapeEmailHtml_(safeOrigin + '/mahalaxmi-logo.jpeg') + '" alt="Mahalaxmi Enterprise" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,0.4);background:#ffffff;object-fit:contain" />'
    : '';
  return '<div style="background:linear-gradient(105deg,#082958,#184d86);color:#ffffff;padding:18px 22px">'
    + '<table role="presentation" style="width:100%;border-collapse:collapse"><tr>'
    + (logoHtml ? '<td style="width:56px;vertical-align:middle">' + logoHtml + '</td>' : '')
    + '<td style="vertical-align:middle">'
    + '<div style="font-size:11px;letter-spacing:1.4px;opacity:.9;font-weight:700">' + escapeEmailHtml_(badge || 'MAHALAXMI ENTERPRISE') + '</div>'
    + '<div style="font-size:18px;font-weight:700;margin-top:3px">' + escapeEmailHtml_(subtitle || 'Official Communication') + '</div>'
    + '</td></tr></table></div>';
}

const MEETING_LOBBY_SHEET_NAME_ = 'Meeting_Lobbies';
const MEETING_LOBBY_HEADERS_ = [
  'ID',
  'Created_At',
  'Updated_At',
  'Event_ID',
  'Token_Hash',
  'Title',
  'Start_ISO',
  'When_Label',
  'Duration_Minutes',
  'Agenda',
  'Meet_Link',
  'Calendar_Link',
  'Doc_URL',
  'Host_Label',
  'Status',
];

function ensureMeetingLobbySheet_() {
  const spreadsheet = getSpreadsheet_();
  let sheet = spreadsheet.getSheetByName(MEETING_LOBBY_SHEET_NAME_);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(MEETING_LOBBY_SHEET_NAME_);
    sheet.getRange(1, 1, 1, MEETING_LOBBY_HEADERS_.length).setValues([MEETING_LOBBY_HEADERS_]);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  } else if (typeof ensureHeaders_ === 'function') {
    ensureHeaders_(sheet, MEETING_LOBBY_HEADERS_);
  }
  return sheet;
}

function hashLobbyToken_(token) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(token || ''));
  return digest.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? '0' : '') + v.toString(16);
  }).join('');
}

function getPublicMeeting_(rawToken) {
  const token = String(rawToken || '').trim();
  if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) {
    throw new Error('This meeting room link is invalid.');
  }
  const sheet = ensureMeetingLobbySheet_();
  const headers = getHeaderMap_(sheet);
  if (!headers.Token_Hash || sheet.getLastRow() < 2) {
    throw new Error('This meeting room was not found.');
  }
  const tokenHash = hashLobbyToken_(token);
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (String(row[headers.Token_Hash - 1] || '') !== tokenHash) continue;
    const status = String(row[headers.Status - 1] || 'ACTIVE');
    const startRaw = row[headers.Start_ISO - 1];
    const startIso = startRaw instanceof Date ? startRaw.toISOString() : String(startRaw || '');
    return {
      title: String(row[headers.Title - 1] || 'Mahalaxmi Enterprise Meeting'),
      startIso: startIso,
      whenLabel: String(row[headers.When_Label - 1] || ''),
      durationMinutes: Number(row[headers.Duration_Minutes - 1] || 30),
      agenda: String(row[headers.Agenda - 1] || ''),
      meetLink: status === 'CANCELLED' ? '' : safeHttpsUrl_(row[headers.Meet_Link - 1]),
      calendarLink: status === 'CANCELLED' ? '' : safeHttpsUrl_(row[headers.Calendar_Link - 1]),
      docUrl: status === 'CANCELLED' ? '' : safeHttpsUrl_(row[headers.Doc_URL - 1]),
      hostLabel: String(row[headers.Host_Label - 1] || 'Mahalaxmi Enterprise'),
      status: status,
    };
  }
  throw new Error('This meeting room was not found or has expired.');
}

function markMeetingLobbyCancelled_(eventId) {
  if (!eventId) return;
  try {
    const sheet = getSpreadsheet_().getSheetByName(MEETING_LOBBY_SHEET_NAME_);
    if (!sheet || sheet.getLastRow() < 2) return;
    const headers = getHeaderMap_(sheet);
    if (!headers.Event_ID || !headers.Status) return;
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
    for (let i = 0; i < rows.length; i += 1) {
      if (String(rows[i][headers.Event_ID - 1] || '') === String(eventId)) {
        sheet.getRange(i + 2, headers.Status).setValue('CANCELLED');
        if (headers.Updated_At) sheet.getRange(i + 2, headers.Updated_At).setValue(new Date());
      }
    }
  } catch (_ignoredLobbyCancel) { /* do not block calendar cancellation */ }
}

function escapeEmailHtml_(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendErpEmail(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Email details are required.');
  }
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  const recordModule = String(payload.moduleName || '').trim();
  const recordId = String(payload.recordId || '').trim();

  const isAdmin = profile.role === 'ADMIN';
  const isAllowedModule = EMAIL_ALLOWED_MODULES_.indexOf(recordModule) !== -1;
  const canEmailModule = isAdmin || (isAllowedModule && (
    permissions.read.indexOf(recordModule) !== -1
    || permissions.create.indexOf(recordModule) !== -1
    || permissions.update.indexOf(recordModule) !== -1
  ));
  if (!canEmailModule) {
    throw new Error('Your role is not permitted to send emails for this module.');
  }

  const to = String(payload.to || '').trim().toLowerCase();
  if (!to || to.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error('Enter a valid recipient email address.');
  }
  const subject = String(payload.subject || '').replace(/[\r\n]+/g, ' ').trim();
  if (!subject || subject.length > 160) {
    throw new Error('Email subject must be between 1 and 160 characters.');
  }
  const message = String(payload.message || '').trim();
  if (!message || message.length > 5000) {
    throw new Error('Email message must be between 1 and 5000 characters.');
  }

  if (typeof MailApp === 'undefined' || typeof MailApp.sendEmail !== 'function') {
    throw new Error('Google Apps Script MailApp is unavailable in this environment.');
  }
  const remainingBefore = typeof MailApp.getRemainingDailyQuota === 'function'
    ? MailApp.getRemainingDailyQuota()
    : 100;
  if (remainingBefore <= 0) {
    throw new Error('Daily email quota is exhausted for today. Please try again tomorrow.');
  }

  const htmlBody = '<div style="font-family:Arial,sans-serif;background:#f3f6fa;padding:18px">'
    + '<div style="color:#172d4a;max-width:600px;margin:0 auto;background:#fff;border:1px solid #dfe6ef;border-radius:12px;overflow:hidden">'
    + buildBrandedEmailHeader_(payload.appOrigin, subject, 'MAHALAXMI ENTERPRISE')
    + '<div style="padding:20px 22px;line-height:1.6;font-size:14px;white-space:pre-wrap">' + escapeEmailHtml_(message) + '</div>'
    + '<div style="background:#f6f9fc;color:#67798f;padding:11px 22px;font-size:11px;border-top:1px solid #e6edf5">Sent securely via Mahalaxmi Enterprise ERP</div>'
    + '</div></div>';

  MailApp.sendEmail({
    to: to,
    subject: subject,
    body: message + '\n\n— Mahalaxmi Enterprise',
    htmlBody: htmlBody,
    name: 'Mahalaxmi Enterprise',
  });

  const remainingAfter = typeof MailApp.getRemainingDailyQuota === 'function'
    ? MailApp.getRemainingDailyQuota()
    : Math.max(0, remainingBefore - 1);

  try {
    const spreadsheet = getSpreadsheet_();
    const notifSheet = spreadsheet.getSheetByName('Notifications');
    if (notifSheet) {
      const notifHeaders = getHeaderMap_(notifSheet);
      const now = new Date();
      const actorId = typeof getEmployeeId_ === 'function' ? getEmployeeId_(identity) : identity;
      const notifObj = {
        ID: typeof Utilities !== 'undefined' ? Utilities.getUuid() : ('MAIL-' + now.getTime()),
        Created_At: now,
        Updated_At: now,
        Employee_ID: actorId,
        Recipient_Email: to,
        Title: subject,
        Message: message.slice(0, 500),
        Entity_Module: recordModule || 'Email',
        Entity_ID: recordId,
        Read_Status: 'SENT',
      };
      const row = Object.keys(notifHeaders).map(function (h) {
        const val = notifObj[h] !== undefined ? notifObj[h] : '';
        return typeof safeSheetValue_ === 'function' ? safeSheetValue_(val) : val;
      });
      notifSheet.appendRow(row);
      if (typeof bumpDataRevision_ === 'function') bumpDataRevision_('Notifications');
    }
  } catch (_ignoredNotif) { /* Do not fail after email is already sent */ }

  if (typeof appendAuditLog_ === 'function') {
    try {
      appendAuditLog_(identity, 'SEND_EMAIL', recordModule || 'Email', recordId || to, null, {
        to: to,
        subject: subject,
      });
    } catch (_ignoredAudit) { /* Do not fail after email is already sent */ }
  }

  return {
    sent: true,
    to: to,
    subject: subject,
    remainingDailyQuota: remainingAfter,
  };
}

function sendDailySummaryEmail() {
  const adminEmail = requireAdmin_();
  const alerts = getBusinessAlerts();
  const today = typeof Utilities !== 'undefined'
    ? Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Kolkata', 'yyyy-MM-dd')
    : new Date().toISOString().slice(0, 10);
  const lines = [
    'Mahalaxmi Enterprise ERP — Daily Summary (' + today + ')',
    '',
    'Pending Orders: ' + (alerts.pendingOrdersCount === null ? 'N/A' : alerts.pendingOrdersCount),
    'Pending Dispatch: ' + (alerts.pendingDispatchCount === null ? 'N/A' : alerts.pendingDispatchCount),
    'Pending Production: ' + (alerts.pendingProductionCount === null ? 'N/A' : alerts.pendingProductionCount),
    'Active Bundles: ' + (alerts.activeBundlesCount === null ? 'N/A' : alerts.activeBundlesCount),
    'Low Stock Items: ' + (alerts.lowStockCount === null ? 'N/A' : alerts.lowStockCount),
    'Machine Alerts: ' + (alerts.machineAlertsCount === null ? 'N/A' : alerts.machineAlertsCount),
  ];
  return sendErpEmail({
    moduleName: 'Reports',
    recordId: today,
    to: adminEmail,
    subject: 'Mahalaxmi ERP Daily Summary — ' + today,
    message: lines.join('\n'),
  });
}

const MEETING_ALLOWED_MODULES_ = [
  'Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders',
  'D2C_Orders', 'Marketplace_Orders', 'Purchase_Orders', 'Dispatch', 'Suppliers',
];

function canScheduleStandaloneMeeting_(profile, permissions) {
  const role = String((profile && profile.role) || '').toUpperCase().replace(/[\s-]+/g, '_');
  if (role === 'ADMIN' || role === 'SUPERVISOR' || role.indexOf('SALES') === 0 || role.indexOf('ACCOUNT') === 0 || role.indexOf('STORE') === 0) {
    return true;
  }
  return MEETING_ALLOWED_MODULES_.some(function (m) {
    return permissions && Array.isArray(permissions.read) && permissions.read.indexOf(m) !== -1;
  });
}

function getMeetingContactOptions() {
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  if (!canScheduleStandaloneMeeting_(profile, permissions)) {
    throw new Error('Your role is not permitted to view meeting contacts.');
  }
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  const empEpoch = cache ? (cache.get('erp-emp-epoch') || '0') : '0';
  const roleEpoch = cache ? (cache.get('erp-role-epoch') || '0') : '0';
  const cacheKey = 'erp-meet-contacts:' + empEpoch + ':' + roleEpoch;
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch (_ignored) { /* ignore malformed cache */ }
    }
  }
  const contacts = [];
  const seen = {};
  const addContact = function (name, rawEmail, label) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || seen[email] || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    seen[email] = true;
    contacts.push({
      name: String(name || email.split('@')[0]).trim().slice(0, 80),
      email: email,
      label: String(label || 'Team').trim().slice(0, 40),
    });
  };
  const spreadsheet = getSpreadsheet_();
  const empSheet = spreadsheet.getSheetByName('Employees');
  if (empSheet && empSheet.getLastRow() > 1) {
    const headers = getHeaderMap_(empSheet);
    if (headers.Email) {
      const rows = typeof readSheetRowsMemo_ === 'function'
        ? readSheetRowsMemo_(empSheet, 'Employees')
        : empSheet.getRange(2, 1, empSheet.getLastRow() - 1, empSheet.getLastColumn()).getValues();
      rows.forEach(function (row) {
        const status = headers.Status ? String(row[headers.Status - 1] || 'ACTIVE').toUpperCase() : 'ACTIVE';
        if (status === 'INACTIVE' || status === 'DISABLED') return;
        const name = headers.Full_Name
          ? row[headers.Full_Name - 1]
          : (headers.Name ? row[headers.Name - 1] : '');
        const dept = headers.Department ? row[headers.Department - 1] : (headers.Designation ? row[headers.Designation - 1] : 'Team');
        addContact(name, row[headers.Email - 1], dept || 'Team');
      });
    }
  }
  const usersSheet = spreadsheet.getSheetByName('Users');
  if (usersSheet && usersSheet.getLastRow() > 1) {
    const headers = getHeaderMap_(usersSheet);
    if (headers.Email) {
      const rows = typeof readSheetRowsMemo_ === 'function'
        ? readSheetRowsMemo_(usersSheet, 'Users')
        : usersSheet.getRange(2, 1, usersSheet.getLastRow() - 1, usersSheet.getLastColumn()).getValues();
      rows.forEach(function (row) {
        const status = headers.Status ? String(row[headers.Status - 1] || 'ACTIVE').toUpperCase() : 'ACTIVE';
        if (status !== 'ACTIVE') return;
        addContact('', row[headers.Email - 1], 'ERP User');
      });
    }
  }
  const result = { contacts: contacts.slice(0, 60) };
  if (cache) cache.put(cacheKey, JSON.stringify(result), 120);
  return result;
}

function listUpcomingErpMeetings(limit) {
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  if (!canScheduleStandaloneMeeting_(profile, permissions)) {
    throw new Error('Your role is not permitted to view upcoming meetings.');
  }
  const maxItems = Math.min(12, Math.max(1, Math.round(Number(limit) || 6)));
  const cache = (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
  const epoch = cache ? (cache.get('erp-meetings-epoch') || '0') : '0';
  const cacheKey = 'erp-upcoming-meets:' + epoch + ':' + maxItems;
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch (_ignored) { /* ignore malformed cache */ }
    }
  }

  const now = new Date();
  const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  const tz = (typeof Session !== 'undefined' && typeof Session.getScriptTimeZone === 'function' && Session.getScriptTimeZone())
    ? Session.getScriptTimeZone()
    : 'Asia/Kolkata';
  const format = function (date, pattern) {
    return typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function'
      ? Utilities.formatDate(date, tz, pattern)
      : date.toISOString();
  };

  let meetings = [];
  let mode = '';
  const hasCalendarApi = typeof Calendar !== 'undefined'
    && Calendar
    && Calendar.Events
    && typeof Calendar.Events.list === 'function';

  if (hasCalendarApi) {
    const res = Calendar.Events.list('primary', {
      timeMin: now.toISOString(),
      timeMax: horizon.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: maxItems,
    });
    const items = (res && Array.isArray(res.items)) ? res.items : [];
    meetings = items.map(function (ev) {
      const startRaw = (ev.start && (ev.start.dateTime || ev.start.date)) || '';
      const startDate = parseMeetingStartDate_(startRaw);
      let meetLink = safeHttpsUrl_(ev.hangoutLink);
      if (!meetLink && ev.conferenceData && Array.isArray(ev.conferenceData.entryPoints)) {
        const videoEntry = ev.conferenceData.entryPoints.filter(function (ep) {
          return ep && ep.entryPointType === 'video' && ep.uri;
        })[0];
        if (videoEntry) meetLink = safeHttpsUrl_(videoEntry.uri);
      }
      return {
        id: String(ev.id || ''),
        title: String(ev.summary || 'Scheduled Meeting').slice(0, 120),
        startAt: startDate ? format(startDate, "yyyy-MM-dd'T'HH:mm") : startRaw,
        whenLabel: startDate ? format(startDate, 'dd MMM, hh:mm a') : startRaw,
        meetLink: meetLink,
        calendarLink: safeHttpsUrl_(ev.htmlLink),
        attendeeCount: Array.isArray(ev.attendees) ? ev.attendees.length : 0,
      };
    });
    mode = 'CALENDAR_API_V3';
  } else if (typeof CalendarApp !== 'undefined' && typeof CalendarApp.getDefaultCalendar === 'function') {
    const events = CalendarApp.getDefaultCalendar().getEvents(now, horizon).slice(0, maxItems);
    meetings = events.map(function (ev) {
      const startDate = ev.getStartTime();
      const guests = typeof ev.getGuestList === 'function' ? ev.getGuestList() : [];
      return {
        id: String(ev.getId() || ''),
        title: String(ev.getTitle() || 'Scheduled Meeting').slice(0, 120),
        startAt: format(startDate, "yyyy-MM-dd'T'HH:mm"),
        whenLabel: format(startDate, 'dd MMM, hh:mm a'),
        meetLink: '',
        calendarLink: '',
        attendeeCount: guests.length,
      };
    });
    mode = 'CALENDAR_APP';
  } else {
    return { meetings: [], mode: 'UNAVAILABLE', message: 'Google Calendar is not enabled yet.' };
  }

  const output = { meetings: meetings, mode: mode, timeZone: tz };
  if (cache) cache.put(cacheKey, JSON.stringify(output), 60);
  return output;
}

function safeHttpsUrl_(url) {
  const value = String(url || '').trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(value) ? value : '';
}

function parseMeetingStartDate_(rawValue) {
  const text = String(rawValue || '').trim();
  if (!text) return null;
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]) - 1;
    const day = Number(localMatch[3]);
    const hour = Number(localMatch[4]);
    const minute = Number(localMatch[5]);
    const second = Number(localMatch[6] || 0);
    const parsed = new Date(year, month, day, hour, minute, second);
    if (isNaN(parsed.getTime()) || parsed.getMonth() !== month || parsed.getDate() !== day) return null;
    return parsed;
  }
  const isoParsed = new Date(text);
  return isNaN(isoParsed.getTime()) ? null : isoParsed;
}

function normalizeMeetingAttendees_(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[,;\n]+/);
  const unique = [];
  list.forEach(function (entry) {
    const email = String(entry || '').trim().toLowerCase();
    if (!email) return;
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Invalid attendee email address: ' + email);
    }
    if (unique.indexOf(email) === -1) unique.push(email);
  });
  if (!unique.length) throw new Error('Enter at least one valid customer or attendee email address.');
  if (unique.length > 10) throw new Error('You can invite up to 10 attendees per meeting.');
  return unique;
}

function buildMeetingConfirmationHtml_(details) {
  const lobbyUrl = safeHttpsUrl_(details.lobbyUrl);
  const meetUrl = safeHttpsUrl_(details.meetLink);
  const calUrl = safeHttpsUrl_(details.calendarLink);
  const rows = [
    ['Meeting', details.title],
    ['Date & Time', details.whenLabel],
    ['Duration', details.durationMinutes + ' minutes'],
  ];
  if (details.description) rows.push(['Agenda / Notes', details.description]);

  const tableRows = rows.map(function (pair) {
    return '<tr>'
      + '<td style="padding:8px 12px;border-bottom:1px solid #e6edf5;color:#5a6e85;font-size:12px;font-weight:700;width:130px;vertical-align:top">'
      + escapeEmailHtml_(pair[0]) + '</td>'
      + '<td style="padding:8px 12px;border-bottom:1px solid #e6edf5;color:#172d4a;font-size:13px;white-space:pre-wrap">'
      + escapeEmailHtml_(pair[1]) + '</td>'
      + '</tr>';
  }).join('');

  const buttons = [];
  if (lobbyUrl) {
    buttons.push(
      '<a href="' + escapeEmailHtml_(lobbyUrl) + '" style="display:inline-block;padding:11px 20px;border-radius:8px;background:#092d60;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;margin:4px 8px 4px 0">Open Meeting Room</a>'
    );
  }
  if (meetUrl) {
    buttons.push(
      '<a href="' + escapeEmailHtml_(meetUrl) + '" style="display:inline-block;padding:11px 20px;border-radius:8px;background:#17764b;color:#ffffff;text-decoration:none;font-weight:700;font-size:13px;margin:4px 8px 4px 0">Join Google Meet</a>'
    );
  }
  if (calUrl) {
    buttons.push(
      '<a href="' + escapeEmailHtml_(calUrl) + '" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#edf4ff;border:1px solid #b9d3f2;color:#092d60;text-decoration:none;font-weight:700;font-size:13px;margin:4px 0">Open in Google Calendar</a>'
    );
  }

  return '<div style="font-family:Arial,sans-serif;background:#f3f6fa;padding:18px">'
    + '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dfe6ef;border-radius:12px;overflow:hidden">'
    + buildBrandedEmailHeader_(details.appOrigin, 'Meeting Confirmation', 'MAHALAXMI ENTERPRISE')
    + '<div style="padding:20px 22px;color:#172d4a;font-size:13px;line-height:1.55">'
    + '<p style="margin:0 0 12px">Namaste,</p>'
    + '<p style="margin:0 0 14px">Your meeting with <strong>Mahalaxmi Enterprise</strong> has been scheduled. Please find the details below:</p>'
    + '<table style="width:100%;border-collapse:collapse;border:1px solid #e6edf5;border-radius:8px;overflow:hidden;margin:0 0 16px">' + tableRows + '</table>'
    + (buttons.length ? '<div style="margin:0 0 16px">' + buttons.join('') + '</div>' : '')
    + (meetUrl ? '<p style="margin:0 0 12px;font-size:11px;color:#5a6e85">Direct Meet link: <a href="' + escapeEmailHtml_(meetUrl) + '" style="color:#1762ad">' + escapeEmailHtml_(meetUrl) + '</a></p>' : '')
    + '<p style="margin:0;color:#4a6078">We look forward to speaking with you.<br/><strong>Team Mahalaxmi Enterprise</strong></p>'
    + '</div>'
    + '<div style="background:#f6f9fc;color:#718198;padding:11px 22px;font-size:11px;border-top:1px solid #e6edf5">'
    + 'Sent securely via Mahalaxmi Enterprise ERP</div>'
    + '</div></div>';
}

function scheduleErpMeeting(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Meeting details are required.');
  }
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  const recordModule = String(payload.moduleName || '').trim();
  const recordId = String(payload.recordId || '').trim();

  const isAdmin = profile.role === 'ADMIN';
  const isStandalone = recordModule === 'Team' || recordModule === 'Dashboard';
  const isAllowedModule = MEETING_ALLOWED_MODULES_.indexOf(recordModule) !== -1;
  const canBook = isAdmin
    || (isStandalone && canScheduleStandaloneMeeting_(profile, permissions))
    || (isAllowedModule && (
      permissions.read.indexOf(recordModule) !== -1
      || permissions.create.indexOf(recordModule) !== -1
      || permissions.update.indexOf(recordModule) !== -1
    ));
  if (!canBook) {
    throw new Error('Your role is not permitted to schedule meetings for this module.');
  }

  const title = String(payload.title || '').replace(/[\r\n]+/g, ' ').trim();
  if (!title || title.length > 160) {
    throw new Error('Meeting title must be between 1 and 160 characters.');
  }
  const startDate = parseMeetingStartDate_(payload.startAt);
  if (!startDate) {
    throw new Error('Choose a valid meeting date and time.');
  }
  const rawDuration = Number(payload.durationMinutes);
  const durationMinutes = isFinite(rawDuration) ? Math.round(rawDuration) : 30;
  if (durationMinutes < 15 || durationMinutes > 240) {
    throw new Error('Meeting duration must be between 15 and 240 minutes.');
  }
  const endDate = new Date(startDate.getTime() + durationMinutes * 60000);
  const attendees = normalizeMeetingAttendees_(payload.attendees);
  const description = String(payload.description || '').trim().slice(0, 2000);
  const createMeetLink = payload.createMeetLink !== false;
  const sendConfirmationEmail = payload.sendConfirmationEmail !== false;
  const updateFollowup = payload.updateFollowup !== false;

  const tz = (typeof Session !== 'undefined' && typeof Session.getScriptTimeZone === 'function' && Session.getScriptTimeZone())
    ? Session.getScriptTimeZone()
    : 'Asia/Kolkata';
  const format = function (date, pattern) {
    return typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function'
      ? Utilities.formatDate(date, tz, pattern)
      : date.toISOString();
  };
  const whenLabel = format(startDate, 'dd MMM yyyy, hh:mm a') + ' (' + tz + ')';
  const localFollowupValue = format(startDate, "yyyy-MM-dd'T'HH:mm");

  let eventId = '';
  let meetLink = '';
  let calendarLink = '';
  let mode = '';
  let meetNote = '';

  const hasCalendarApi = typeof Calendar !== 'undefined'
    && Calendar
    && Calendar.Events
    && typeof Calendar.Events.insert === 'function';

  if (hasCalendarApi) {
    const resource = {
      summary: title,
      description: description || ('Scheduled via Mahalaxmi Enterprise ERP' + (recordId ? ' (' + recordModule + ' #' + recordId + ')' : '')),
      start: { dateTime: format(startDate, "yyyy-MM-dd'T'HH:mm:ss"), timeZone: tz },
      end: { dateTime: format(endDate, "yyyy-MM-dd'T'HH:mm:ss"), timeZone: tz },
      attendees: attendees.map(function (addr) { return { email: addr }; }),
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 60 },
          { method: 'popup', minutes: 15 },
        ],
      },
    };
    if (createMeetLink) {
      resource.conferenceData = {
        createRequest: {
          requestId: 'mlx-' + (typeof Utilities !== 'undefined' ? Utilities.getUuid() : String(new Date().getTime())),
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      };
    }
    const created = Calendar.Events.insert(resource, 'primary', {
      conferenceDataVersion: createMeetLink ? 1 : 0,
      sendUpdates: 'all',
    });
    eventId = String((created && created.id) || '');
    calendarLink = safeHttpsUrl_(created && created.htmlLink);
    meetLink = safeHttpsUrl_(created && created.hangoutLink);
    if (!meetLink && created && created.conferenceData && Array.isArray(created.conferenceData.entryPoints)) {
      const videoEntry = created.conferenceData.entryPoints.filter(function (ep) {
        return ep && ep.entryPointType === 'video' && ep.uri;
      })[0];
      if (videoEntry) meetLink = safeHttpsUrl_(videoEntry.uri);
    }
    mode = 'CALENDAR_API_V3';
    if (createMeetLink && !meetLink) {
      meetNote = 'Calendar event booked, but Google Meet link was not returned by Google Workspace.';
    }
  } else if (typeof CalendarApp !== 'undefined' && typeof CalendarApp.getDefaultCalendar === 'function') {
    const cal = CalendarApp.getDefaultCalendar();
    const calEvent = cal.createEvent(title, startDate, endDate, {
      description: description || ('Scheduled via Mahalaxmi Enterprise ERP' + (recordId ? ' (' + recordModule + ' #' + recordId + ')' : '')),
      guests: attendees.join(','),
      sendInvites: true,
    });
    eventId = calEvent && typeof calEvent.getId === 'function' ? String(calEvent.getId()) : '';
    mode = 'CALENDAR_APP';
    if (createMeetLink) {
      meetNote = 'Calendar invite sent! For automatic Google Meet links, enable "Google Calendar API (v3)" under Apps Script Services (+).';
    }
  } else {
    throw new Error('Google Calendar service is unavailable. Enable Calendar access in Apps Script and redeploy.');
  }

  let lobbyUrl = '';
  const appOrigin = safeHttpsUrl_(payload.appOrigin).replace(/\/+$/, '');
  const docUrl = safeHttpsUrl_(payload.docUrl);
  try {
    const rawLobbyToken = (typeof generateShortCode_ === 'function')
      ? generateShortCode_(10)
      : ((typeof Utilities !== 'undefined' && typeof Utilities.getUuid === 'function')
        ? Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase()
        : '');
    if (rawLobbyToken && typeof Utilities !== 'undefined' && typeof Utilities.computeDigest === 'function') {
      const lobbySheet = ensureMeetingLobbySheet_();
      const lobbyHeaders = getHeaderMap_(lobbySheet);
      const nowLobby = new Date();
      const lobbyRecord = {
        ID: Utilities.getUuid(),
        Created_At: nowLobby,
        Updated_At: nowLobby,
        Event_ID: eventId,
        Token_Hash: hashLobbyToken_(rawLobbyToken),
        Title: title,
        Start_ISO: startDate.toISOString(),
        When_Label: whenLabel,
        Duration_Minutes: durationMinutes,
        Agenda: description,
        Meet_Link: meetLink,
        Calendar_Link: calendarLink,
        Doc_URL: docUrl,
        Host_Label: 'Mahalaxmi Enterprise',
        Status: 'ACTIVE',
      };
      lobbySheet.appendRow(Object.keys(lobbyHeaders).map(function (h) {
        const val = lobbyRecord[h] !== undefined ? lobbyRecord[h] : '';
        return typeof safeSheetValue_ === 'function' ? safeSheetValue_(val) : val;
      }));
      if (appOrigin) {
        lobbyUrl = appOrigin + '/m/' + encodeURIComponent(rawLobbyToken);
      }
    }
  } catch (_ignoredLobby) { /* keep booked calendar event even if lobby save fails */ }

  let emailSent = false;
  let emailQuotaLeft = null;
  if (sendConfirmationEmail && typeof MailApp !== 'undefined' && typeof MailApp.sendEmail === 'function') {
    try {
      const remaining = typeof MailApp.getRemainingDailyQuota === 'function'
        ? MailApp.getRemainingDailyQuota()
        : 100;
      if (remaining > 0) {
        const plainLines = [
          'Namaste,',
          '',
          'Your meeting with Mahalaxmi Enterprise has been scheduled.',
          'Meeting: ' + title,
          'Date & Time: ' + whenLabel,
          'Duration: ' + durationMinutes + ' minutes',
        ];
        if (description) plainLines.push('Agenda / Notes: ' + description);
        if (lobbyUrl) plainLines.push('', 'Open Meeting Room: ' + lobbyUrl);
        if (meetLink) plainLines.push('Join Google Meet: ' + meetLink);
        if (calendarLink) plainLines.push('Google Calendar: ' + calendarLink);
        plainLines.push('', 'Regards,', 'Team Mahalaxmi Enterprise');

        const htmlBody = buildMeetingConfirmationHtml_({
          title: title,
          whenLabel: whenLabel,
          durationMinutes: durationMinutes,
          description: description,
          lobbyUrl: lobbyUrl,
          meetLink: meetLink,
          calendarLink: calendarLink,
          appOrigin: appOrigin,
        });
        MailApp.sendEmail({
          to: attendees.join(','),
          subject: 'Meeting Confirmed: ' + title + ' (' + whenLabel + ')',
          body: plainLines.join('\n'),
          htmlBody: htmlBody,
          name: 'Mahalaxmi Enterprise',
        });
        emailSent = true;
        emailQuotaLeft = typeof MailApp.getRemainingDailyQuota === 'function'
          ? MailApp.getRemainingDailyQuota()
          : Math.max(0, remaining - 1);
      }
    } catch (_ignoredEmail) { /* Keep booked calendar event even if MailApp fails */ }
  }

  let followupUpdated = false;
  if (updateFollowup && recordId && (recordModule === 'Leads' || recordModule === 'Customers')) {
    const canUpdateModule = isAdmin || (Array.isArray(permissions.update) && permissions.update.indexOf(recordModule) !== -1);
    if (canUpdateModule && typeof saveRecord === 'function') {
      try {
        const patch = {
          ID: recordId,
          Status: 'NEXT_FOLLOWUP',
          Next_Followup_At: localFollowupValue,
          Followup_Notes: ('Meeting: ' + title + (meetLink ? ' | Meet: ' + meetLink : '')).slice(0, 480),
        };
        saveRecord({ sheetName: recordModule, record: patch });
        followupUpdated = true;
      } catch (_ignoredFollowup) { /* Do not fail after meeting is already booked */ }
    }
  }

  try {
    const spreadsheet = getSpreadsheet_();
    const notifSheet = spreadsheet.getSheetByName('Notifications');
    if (notifSheet) {
      const notifHeaders = getHeaderMap_(notifSheet);
      const now = new Date();
      const actorId = typeof getEmployeeId_ === 'function' ? getEmployeeId_(identity) : identity;
      const notifObj = {
        ID: typeof Utilities !== 'undefined' ? Utilities.getUuid() : ('MEET-' + now.getTime()),
        Created_At: now,
        Updated_At: now,
        Employee_ID: actorId,
        Recipient_Email: attendees.join(', '),
        Title: ('Meeting: ' + title).slice(0, 160),
        Message: (whenLabel + ' · ' + durationMinutes + ' min' + (meetLink ? ' · ' + meetLink : '')).slice(0, 500),
        Entity_Module: recordModule || 'Meeting',
        Entity_ID: recordId || eventId,
        Read_Status: 'MEETING_BOOKED',
      };
      notifSheet.appendRow(Object.keys(notifHeaders).map(function (h) {
        const val = notifObj[h] !== undefined ? notifObj[h] : '';
        return typeof safeSheetValue_ === 'function' ? safeSheetValue_(val) : val;
      }));
      if (typeof bumpDataRevision_ === 'function') bumpDataRevision_('Notifications');
    }
  } catch (_ignoredNotif) { /* Do not fail after meeting is already booked */ }

  if (typeof appendAuditLog_ === 'function') {
    try {
      appendAuditLog_(identity, 'SCHEDULE_MEETING', recordModule || 'Meeting', recordId || eventId, null, {
        title: title,
        startAt: localFollowupValue,
        durationMinutes: durationMinutes,
        attendees: attendees,
        meetLink: meetLink,
        mode: mode,
        emailSent: emailSent,
      });
    } catch (_ignoredAudit) { /* Do not fail after meeting is already booked */ }
  }

  if (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function') {
    try {
      const nextMeetEpoch = typeof Utilities !== 'undefined' ? Utilities.getUuid() : String(new Date().getTime());
      CacheService.getScriptCache().put('erp-meetings-epoch', nextMeetEpoch, 300);
    } catch (_ignoredEpoch) { /* ignore cache errors */ }
  }

  return {
    booked: true,
    eventId: eventId,
    title: title,
    startAt: localFollowupValue,
    whenLabel: whenLabel,
    durationMinutes: durationMinutes,
    attendees: attendees,
    meetLink: meetLink,
    lobbyUrl: lobbyUrl,
    calendarLink: calendarLink,
    emailSent: emailSent,
    remainingDailyQuota: emailQuotaLeft,
    mode: mode,
    meetNote: meetNote,
    followupUpdated: followupUpdated,
  };
}

function cancelErpMeeting(eventId) {
  const id = String(eventId || '').trim();
  if (!id || id.length > 256) {
    throw new Error('A valid meeting event ID is required.');
  }
  const identity = getIdentity_();
  const profile = getRoleProfile_(identity);
  const permissions = getPermissionSnapshot_(profile);
  if (!canScheduleStandaloneMeeting_(profile, permissions)) {
    throw new Error('Your role is not permitted to cancel meetings.');
  }

  let mode = '';
  let cancelledTitle = '';
  const hasCalendarApi = typeof Calendar !== 'undefined'
    && Calendar
    && Calendar.Events
    && typeof Calendar.Events.remove === 'function';

  if (hasCalendarApi) {
    try {
      if (typeof Calendar.Events.get === 'function') {
        const existing = Calendar.Events.get('primary', id);
        cancelledTitle = String((existing && existing.summary) || '').slice(0, 120);
      }
    } catch (_ignoredGet) { /* proceed to delete */ }
    Calendar.Events.remove('primary', id, { sendUpdates: 'all' });
    mode = 'CALENDAR_API_V3';
  } else if (typeof CalendarApp !== 'undefined' && typeof CalendarApp.getDefaultCalendar === 'function') {
    const ev = CalendarApp.getDefaultCalendar().getEventById(id);
    if (!ev) throw new Error('Meeting event was not found.');
    cancelledTitle = typeof ev.getTitle === 'function' ? String(ev.getTitle() || '').slice(0, 120) : '';
    ev.deleteEvent();
    mode = 'CALENDAR_APP';
  } else {
    throw new Error('Google Calendar service is unavailable.');
  }

  markMeetingLobbyCancelled_(id);
  if (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function') {
    try {
      const nextMeetEpoch = typeof Utilities !== 'undefined' ? Utilities.getUuid() : String(new Date().getTime());
      CacheService.getScriptCache().put('erp-meetings-epoch', nextMeetEpoch, 300);
    } catch (_ignoredEpoch) { /* ignore cache errors */ }
  }

  if (typeof appendAuditLog_ === 'function') {
    try {
      appendAuditLog_(identity, 'CANCEL_MEETING', 'Calendar', id, { title: cancelledTitle }, null);
    } catch (_ignoredAudit) { /* do not fail after cancellation */ }
  }

  return { cancelled: true, eventId: id, title: cancelledTitle, mode: mode };
}

function deleteErpMeetingRecord(eventId) {
  const adminEmail = requireAdmin_();
  const id = String(eventId || '').trim();
  if (!id || id.length > 256) {
    throw new Error('A valid meeting event ID is required.');
  }
  try {
    cancelErpMeeting(id);
  } catch (_ignoredCal) { /* still remove lobby record if calendar event already gone */ }

  let deletedRows = 0;
  try {
    const sheet = getSpreadsheet_().getSheetByName(MEETING_LOBBY_SHEET_NAME_);
    if (sheet && sheet.getLastRow() >= 2) {
      const headers = getHeaderMap_(sheet);
      if (headers.Event_ID) {
        const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (String(rows[i][headers.Event_ID - 1] || '') === id) {
            sheet.deleteRow(i + 2);
            deletedRows += 1;
          }
        }
      }
    }
  } catch (_ignoredSheet) { /* ignore */ }

  if (typeof appendAuditLog_ === 'function') {
    try {
      appendAuditLog_(adminEmail, 'DELETE_MEETING_RECORD', MEETING_LOBBY_SHEET_NAME_, id, null, { deletedRows: deletedRows });
    } catch (_ignoredAudit) { /* ignore */ }
  }
  return { deleted: true, eventId: id, deletedRows: deletedRows };
}

function createSimpleOrder(payload) {
  const user = requireAuthenticatedUser_();
  requireModuleAccess_(user, 'Sales_Orders', 'create');
  const data = payload || {};
  const idemKey = String(data.idempotencyKey || '').trim();
  if (!idemKey) throw new Error('Missing idempotencyKey.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    const cachedId = cache.get('simple-order:' + idemKey);
    if (cachedId) {
      return { ok: true, id: cachedId, duplicate: true };
    }

    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) throw new Error('At least one product is required.');

    let hasMissingPrice = false;
    let totalAmount = 0;
    const cleanItems = items.map(function (it) {
      const qty = Number(it.qty || 0);
      if (!isFinite(qty) || qty <= 0) throw new Error('Quantity must be greater than 0.');
      const hasPrice = it.price !== '' && it.price !== null && it.price !== undefined && Number(it.price) > 0;
      const unitPrice = hasPrice ? Number(it.price) : '';
      if (!hasPrice) hasMissingPrice = true;
      else totalAmount += unitPrice * qty;
      return {
        productId: String(it.productId || ''),
        productName: String(it.productName || 'Product'),
        qty: qty,
        unitPrice: unitPrice,
      };
    });

    const ss = getSpreadsheet_();
    const ordersSheet = ss.getSheetByName('Sales_Orders');
    const itemsSheet = ss.getSheetByName('Sales_Order_Items');
    if (!ordersSheet) throw new Error('Sales_Orders sheet not found.');

    const orderId = 'SO-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const nowIso = new Date().toISOString();
    const orderStatus = hasMissingPrice ? 'PRICE_PENDING' : 'CONFIRMED';

    const orderData = {
      ID: orderId,
      Customer_ID: String(data.customerId || ''),
      Customer_Name: String(data.customerName || 'Walk-in Customer'),
      Phone: String(data.customerPhone || ''),
      Order_Date: nowIso.slice(0, 10),
      Total_Amount: hasMissingPrice ? '' : totalAmount,
      Status: orderStatus,
      Notes: hasMissingPrice ? 'Price pending owner approval' : String(data.notes || ''),
      Created_By: user.email,
      Created_At: nowIso,
    };

    const oHeaders = ordersSheet.getRange(1, 1, 1, ordersSheet.getLastColumn()).getValues()[0];
    const oRow = oHeaders.map(function (h) {
      const k = String(h || '').trim();
      return orderData[k] !== undefined ? orderData[k] : '';
    });
    ordersSheet.appendRow(oRow);

    if (itemsSheet) {
      const iHeaders = itemsSheet.getRange(1, 1, 1, itemsSheet.getLastColumn()).getValues()[0];
      cleanItems.forEach(function (ci) {
        const itemObj = {
          ID: 'SOI-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
          Order_ID: orderId,
          Product_ID: ci.productId,
          Product_Name: ci.productName,
          Quantity: ci.qty,
          Unit_Price: ci.unitPrice,
          Line_Total: ci.unitPrice === '' ? '' : ci.unitPrice * ci.qty,
        };
        const iRow = iHeaders.map(function (h) {
          const k = String(h || '').trim();
          return itemObj[k] !== undefined ? itemObj[k] : '';
        });
        itemsSheet.appendRow(iRow);
      });
    }

    cache.put('simple-order:' + idemKey, orderId, 3600);
    return { ok: true, id: orderId, status: orderStatus, totalAmount: hasMissingPrice ? null : totalAmount };
  } finally {
    lock.releaseLock();
  }
}

function getDataAuditReport() {
  const user = requireAuthenticatedUser_();
  if (user.role !== 'ADMIN') {
    throw new Error('Only ADMIN can view the data audit report.');
  }
  const ss = getSpreadsheet_();
  const prodSheet = ss.getSheetByName('Products');
  const leadSheet = ss.getSheetByName('Leads');

  let productsTotal = 0;
  let missingSellingPrice = 0;
  let missingCostPrice = 0;
  let missingStock = 0;
  let missingHsn = 0;
  let missingGst = 0;

  if (prodSheet && prodSheet.getLastRow() > 1) {
    const pVals = prodSheet.getDataRange().getValues();
    const pHead = pVals[0].map(function (h) { return String(h || '').trim(); });
    const idx = function (name) { return pHead.indexOf(name); };
    const spI = idx('Selling_Price');
    const cpI = idx('Cost_Price');
    const stI = idx('Current_Stock');
    const hsnI = idx('HSN');
    const gstI = idx('GST_Rate');
    productsTotal = pVals.length - 1;
    for (let r = 1; r < pVals.length; r += 1) {
      const row = pVals[r];
      if (spI === -1 || row[spI] === '' || row[spI] === null) missingSellingPrice += 1;
      if (cpI === -1 || row[cpI] === '' || row[cpI] === null) missingCostPrice += 1;
      if (stI === -1 || row[stI] === '' || row[stI] === null) missingStock += 1;
      if (hsnI === -1 || String(row[hsnI] || '').trim() === '') missingHsn += 1;
      if (gstI === -1 || row[gstI] === '' || row[gstI] === null) missingGst += 1;
    }
  }

  let leadsTotal = 0;
  let missingLeadIds = 0;
  let duplicateLeadPhones = 0;
  if (leadSheet && leadSheet.getLastRow() > 1) {
    const lVals = leadSheet.getDataRange().getValues();
    const lHead = lVals[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    const idI = lHead.indexOf('id');
    const phI = lHead.indexOf('phone');
    const seenPhones = {};
    leadsTotal = lVals.length - 1;
    for (let r = 1; r < lVals.length; r += 1) {
      const row = lVals[r];
      if (idI === -1 || String(row[idI] || '').trim() === '') missingLeadIds += 1;
      if (phI !== -1) {
        const norm = String(row[phI] || '').replace(/\D/g, '').slice(-10);
        if (norm) {
          if (seenPhones[norm]) duplicateLeadPhones += 1;
          else seenPhones[norm] = true;
        }
      }
    }
  }

  return {
    ok: true,
    productsTotal: productsTotal,
    missingSellingPrice: missingSellingPrice,
    missingCostPrice: missingCostPrice,
    missingStock: missingStock,
    missingHsn: missingHsn,
    missingGst: missingGst,
    leadsTotal: leadsTotal,
    missingLeadIds: missingLeadIds,
    duplicateLeadPhones: duplicateLeadPhones,
  };
}

function approveOrderPrice(payload) {
  const user = requireAuthenticatedUser_();
  if (user.role !== 'ADMIN') throw new Error('Only ADMIN can approve order prices.');
  const data = payload || {};
  const orderId = String(data.orderId || '').trim();
  if (!orderId) throw new Error('orderId is required.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    const ordersSheet = ss.getSheetByName('Sales_Orders');
    const itemsSheet = ss.getSheetByName('Sales_Order_Items');
    const prodSheet = ss.getSheetByName('Products');
    if (!ordersSheet) throw new Error('Sales_Orders sheet not found.');

    const oVals = ordersSheet.getDataRange().getValues();
    const oHead = oVals[0].map(function (h) { return String(h || '').trim(); });
    const idI = oHead.indexOf('ID');
    const stI = oHead.indexOf('Status');
    const totI = oHead.indexOf('Total_Amount');
    let orderRow = -1;
    for (let r = 1; r < oVals.length; r += 1) {
      if (String(oVals[r][idI] || '').trim() === orderId) { orderRow = r + 1; break; }
    }
    if (orderRow === -1) throw new Error('Order not found: ' + orderId);
    const oldStatus = String(oVals[orderRow - 1][stI] || '');
    if (oldStatus !== 'PRICE_PENDING') throw new Error('Invalid status jump from ' + oldStatus);

    const priceMap = data.itemPrices || {};
    let newTotal = 0;
    if (itemsSheet) {
      const iVals = itemsSheet.getDataRange().getValues();
      const iHead = iVals[0].map(function (h) { return String(h || '').trim(); });
      const iOrdI = iHead.indexOf('Order_ID');
      const iProdI = iHead.indexOf('Product_ID');
      const iQtyI = iHead.indexOf('Quantity');
      const iUpI = iHead.indexOf('Unit_Price');
      const iLtI = iHead.indexOf('Line_Total');
      for (let r = 1; r < iVals.length; r += 1) {
        if (String(iVals[r][iOrdI] || '').trim() === orderId) {
          const pid = String(iVals[r][iProdI] || '').trim();
          const qty = Number(iVals[r][iQtyI] || 0);
          const up = priceMap[pid] !== undefined ? Number(priceMap[pid]) : Number(iVals[r][iUpI] || 0);
          if (!isFinite(up) || up <= 0) throw new Error('Valid price required for product ' + pid);
          itemsSheet.getRange(r + 1, iUpI + 1).setValue(up);
          itemsSheet.getRange(r + 1, iLtI + 1).setValue(up * qty);
          newTotal += up * qty;

          if (prodSheet && priceMap[pid] !== undefined) {
            const pVals = prodSheet.getDataRange().getValues();
            const pHead = pVals[0].map(function (h) { return String(h || '').trim(); });
            const pIdI = pHead.indexOf('ID');
            const pSpI = pHead.indexOf('Selling_Price');
            if (pIdI !== -1 && pSpI !== -1) {
              for (let pr = 1; pr < pVals.length; pr += 1) {
                if (String(pVals[pr][pIdI] || '').trim() === pid) {
                  prodSheet.getRange(pr + 1, pSpI + 1).setValue(up);
                  break;
                }
              }
            }
          }
        }
      }
    }

    ordersSheet.getRange(orderRow, stI + 1).setValue('CONFIRMED');
    if (totI !== -1) ordersSheet.getRange(orderRow, totI + 1).setValue(newTotal);
    return { ok: true, orderId: orderId, oldStatus: oldStatus, newStatus: 'CONFIRMED', totalAmount: newTotal };
  } finally {
    lock.releaseLock();
  }
}

function assignProductionTask(payload) {
  const user = requireAuthenticatedUser_();
  if (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR') {
    throw new Error('Only ADMIN or SUPERVISOR can assign production tasks.');
  }
  const data = payload || {};
  const orderId = String(data.orderId || '').trim();
  const workerEmail = String(data.workerEmail || '').trim();
  if (!orderId || !workerEmail) throw new Error('orderId and workerEmail are required.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    const tasksSheet = ss.getSheetByName('Tasks');
    if (!tasksSheet) throw new Error('Tasks sheet not found.');
    const taskId = 'TSK-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const headers = tasksSheet.getRange(1, 1, 1, tasksSheet.getLastColumn()).getValues()[0];
    const taskObj = {
      ID: taskId,
      Title: 'Produce ' + String(data.productName || 'Order') + ' (' + (data.qty || 1) + ')',
      Assigned_To: workerEmail,
      Machine_ID: String(data.machineId || ''),
      Order_ID: orderId,
      Product_ID: String(data.productId || ''),
      Target_Qty: Number(data.qty || 1),
      Status: 'PENDING',
      Created_By: user.email,
      Created_At: new Date().toISOString(),
    };
    const row = headers.map(function (h) {
      const k = String(h || '').trim();
      return taskObj[k] !== undefined ? taskObj[k] : '';
    });
    tasksSheet.appendRow(row);
    return { ok: true, taskId: taskId, status: 'PENDING' };
  } finally {
    lock.releaseLock();
  }
}

function workerUpdateTask(payload) {
  const user = requireAuthenticatedUser_();
  const data = payload || {};
  const taskId = String(data.taskId || '').trim();
  const action = String(data.action || '').trim();
  if (!taskId || (action !== 'start' && action !== 'finish')) {
    throw new Error('taskId and valid action (start/finish) are required.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = getSpreadsheet_();
    const tasksSheet = ss.getSheetByName('Tasks');
    if (!tasksSheet) throw new Error('Tasks sheet not found.');
    const vals = tasksSheet.getDataRange().getValues();
    const head = vals[0].map(function (h) { return String(h || '').trim(); });
    const idI = head.indexOf('ID');
    const stI = head.indexOf('Status');
    let rowNum = -1;
    for (let r = 1; r < vals.length; r += 1) {
      if (String(vals[r][idI] || '').trim() === taskId) { rowNum = r + 1; break; }
    }
    if (rowNum === -1) throw new Error('Task not found: ' + taskId);

    if (action === 'start') {
      tasksSheet.getRange(rowNum, stI + 1).setValue('IN_PROGRESS');
      return { ok: true, taskId: taskId, status: 'IN_PROGRESS', updatedBy: user.email };
    }

    const goodQty = Number(data.goodQty || 0);
    const rejectedQty = Number(data.rejectedQty || 0);
    if (!isFinite(goodQty) || goodQty < 0 || !isFinite(rejectedQty) || rejectedQty < 0) {
      throw new Error('goodQty and rejectedQty must be >= 0.');
    }
    const newStatus = data.partial ? 'IN_PROGRESS' : 'COMPLETED';
    tasksSheet.getRange(rowNum, stI + 1).setValue(newStatus);
    return { ok: true, taskId: taskId, status: newStatus, goodQty: goodQty, rejectedQty: rejectedQty };
  } finally {
    lock.releaseLock();
  }
}

function packAndDispatchOrder(payload) {
  const user = requireAuthenticatedUser_();
  if (user.role !== 'ADMIN' && user.role !== 'SUPERVISOR' && !user.role.includes('PACK')) {
    throw new Error('Only Packing, Supervisor, or Admin can pack/dispatch orders.');
  }
  const data = payload || {};
  const orderId = String(data.orderId || '').trim();
  const step = String(data.step || '').trim();
  const idemKey = String(data.idempotencyKey || (orderId + ':' + step)).trim();
  if (!orderId || (step !== 'pack' && step !== 'dispatch')) {
    throw new Error('orderId and step (pack/dispatch) are required.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get('pack-dispatch:' + idemKey)) {
      return { ok: true, orderId: orderId, step: step, duplicate: true };
    }

    const ss = getSpreadsheet_();
    const ordersSheet = ss.getSheetByName('Sales_Orders');
    const itemsSheet = ss.getSheetByName('Sales_Order_Items');
    const prodSheet = ss.getSheetByName('Products');
    const dispatchSheet = ss.getSheetByName('Dispatch');
    if (!ordersSheet) throw new Error('Sales_Orders sheet not found.');

    const oVals = ordersSheet.getDataRange().getValues();
    const oHead = oVals[0].map(function (h) { return String(h || '').trim(); });
    const idI = oHead.indexOf('ID');
    const stI = oHead.indexOf('Status');
    let orderRow = -1;
    for (let r = 1; r < oVals.length; r += 1) {
      if (String(oVals[r][idI] || '').trim() === orderId) { orderRow = r + 1; break; }
    }
    if (orderRow === -1) throw new Error('Order not found: ' + orderId);
    const oldStatus = String(oVals[orderRow - 1][stI] || '');

    if (step === 'pack') {
      if (oldStatus !== 'READY_TO_PACK' && oldStatus !== 'CONFIRMED') {
        throw new Error('Order cannot be packed from status ' + oldStatus);
      }
      ordersSheet.getRange(orderRow, stI + 1).setValue('PACKED');
      cache.put('pack-dispatch:' + idemKey, 'PACKED', 3600);
      return { ok: true, orderId: orderId, oldStatus: oldStatus, newStatus: 'PACKED' };
    }

    if (oldStatus !== 'PACKED') {
      throw new Error('Order must be PACKED before dispatch (current: ' + oldStatus + ')');
    }

    if (itemsSheet && prodSheet) {
      const iVals = itemsSheet.getDataRange().getValues();
      const iHead = iVals[0].map(function (h) { return String(h || '').trim(); });
      const iOrdI = iHead.indexOf('Order_ID');
      const iProdI = iHead.indexOf('Product_ID');
      const iQtyI = iHead.indexOf('Quantity');

      const pVals = prodSheet.getDataRange().getValues();
      const pHead = pVals[0].map(function (h) { return String(h || '').trim(); });
      const pIdI = pHead.indexOf('ID');
      const pStI = pHead.indexOf('Current_Stock');

      if (pIdI !== -1 && pStI !== -1) {
        for (let r = 1; r < iVals.length; r += 1) {
          if (String(iVals[r][iOrdI] || '').trim() === orderId) {
            const pid = String(iVals[r][iProdI] || '').trim();
            const qty = Number(iVals[r][iQtyI] || 0);
            for (let pr = 1; pr < pVals.length; pr += 1) {
              if (String(pVals[pr][pIdI] || '').trim() === pid) {
                const cur = pVals[pr][pStI] === '' ? 0 : Number(pVals[pr][pStI] || 0);
                prodSheet.getRange(pr + 1, pStI + 1).setValue(Math.max(0, cur - qty));
                break;
              }
            }
          }
        }
      }
    }

    if (dispatchSheet) {
      const dHeaders = dispatchSheet.getRange(1, 1, 1, dispatchSheet.getLastColumn()).getValues()[0];
      const dObj = {
        ID: 'DSP-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
        Order_ID: orderId,
        Courier: String(data.courier || ''),
        Tracking_Number: String(data.trackingNumber || ''),
        Dispatch_Date: new Date().toISOString().slice(0, 10),
        Status: 'DISPATCHED',
        Created_By: user.email,
      };
      dispatchSheet.appendRow(dHeaders.map(function (h) {
        const k = String(h || '').trim();
        return dObj[k] !== undefined ? dObj[k] : '';
      }));
    }

    ordersSheet.getRange(orderRow, stI + 1).setValue('DISPATCHED');
    cache.put('pack-dispatch:' + idemKey, 'DISPATCHED', 3600);
    return { ok: true, orderId: orderId, oldStatus: oldStatus, newStatus: 'DISPATCHED' };
  } finally {
    lock.releaseLock();
  }
}

function receiveOrderPayment(payload) {
  const user = requireAuthenticatedUser_();
  if (user.role !== 'ADMIN') throw new Error('Only ADMIN can record payments.');
  const data = payload || {};
  const orderId = String(data.orderId || '').trim();
  const amount = Number(data.amount || 0);
  const mode = String(data.mode || 'Cash').trim();
  const payDate = String(data.paymentDate || new Date().toISOString().slice(0, 10)).trim();
  const idemKey = String(data.idempotencyKey || '').trim();
  if (!orderId || !isFinite(amount) || amount <= 0) {
    throw new Error('orderId and positive amount are required.');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    if (idemKey && cache.get('pay:' + idemKey)) {
      return { ok: true, orderId: orderId, duplicate: true };
    }

    const ss = getSpreadsheet_();
    const paySheet = ss.getSheetByName('Payments');
    const ordersSheet = ss.getSheetByName('Sales_Orders');
    if (!paySheet) throw new Error('Payments sheet not found.');

    const payId = 'PAY-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const pHeaders = paySheet.getRange(1, 1, 1, paySheet.getLastColumn()).getValues()[0];
    const payObj = {
      ID: payId,
      Order_ID: orderId,
      Amount: amount,
      Mode: mode,
      Payment_Date: payDate,
      Created_By: user.email,
      Created_At: new Date().toISOString(),
    };
    paySheet.appendRow(pHeaders.map(function (h) {
      const k = String(h || '').trim();
      return payObj[k] !== undefined ? payObj[k] : '';
    }));

    let paymentStatus = 'PARTIAL';
    if (ordersSheet) {
      const oVals = ordersSheet.getDataRange().getValues();
      const oHead = oVals[0].map(function (h) { return String(h || '').trim(); });
      const idI = oHead.indexOf('ID');
      const totI = oHead.indexOf('Total_Amount');
      const psI = oHead.indexOf('Payment_Status');
      let orderTotal = 0;
      let orderRow = -1;
      for (let r = 1; r < oVals.length; r += 1) {
        if (String(oVals[r][idI] || '').trim() === orderId) {
          orderRow = r + 1;
          orderTotal = Number(oVals[r][totI] || 0);
          break;
        }
      }
      const allPay = paySheet.getDataRange().getValues();
      const ph = allPay[0].map(function (h) { return String(h || '').trim(); });
      const pOrdI = ph.indexOf('Order_ID');
      const pAmtI = ph.indexOf('Amount');
      let totalPaid = 0;
      for (let pr = 1; pr < allPay.length; pr += 1) {
        if (String(allPay[pr][pOrdI] || '').trim() === orderId) {
          totalPaid += Number(allPay[pr][pAmtI] || 0);
        }
      }
      paymentStatus = orderTotal > 0 && totalPaid >= orderTotal ? 'PAID' : totalPaid > 0 ? 'PARTIAL' : 'UNPAID';
      if (orderRow !== -1 && psI !== -1) {
        ordersSheet.getRange(orderRow, psI + 1).setValue(paymentStatus);
      }
    }

    if (idemKey) cache.put('pay:' + idemKey, payId, 3600);
    return { ok: true, id: payId, orderId: orderId, amount: amount, paymentStatus: paymentStatus };
  } finally {
    lock.releaseLock();
  }
}
