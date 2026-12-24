var ERP_PROXY_IDENTITY = '';
var REQUEST_MEMO_ = null;

function resetRequestMemo_() {
  REQUEST_MEMO_ = {
    spreadsheet: null,
    roleProfiles: {},
    permissions: {},
    employeeIds: {},
    headerMaps: {},
    sheetRows: {},
    revisions: {},
  };
}

function getIdentity_() {
  if (ERP_PROXY_IDENTITY) return String(ERP_PROXY_IDENTITY).toLowerCase();
  const email = Session.getActiveUser().getEmail();
  if (!email) {
    throw new Error('Unable to verify your ERP account through the authorized sign-in service.');
  }
  return email.toLowerCase();
}

function getScriptCacheSafe_() {
  return (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
}

function getRoleProfile_(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (REQUEST_MEMO_ && REQUEST_MEMO_.roleProfiles[normalizedEmail]) {
    return REQUEST_MEMO_.roleProfiles[normalizedEmail];
  }
  const cache = getScriptCacheSafe_();
  const roleEpoch = cache ? (cache.get('erp-role-epoch') || '0') : '0';
  const roleCacheKey = 'erp-role:' + roleEpoch + ':' + normalizedEmail;
  if (cache) {
    const cachedRole = cache.get(roleCacheKey);
    if (cachedRole) {
      try {
        const parsed = JSON.parse(cachedRole);
        if (parsed && parsed.role) {
          if (REQUEST_MEMO_) REQUEST_MEMO_.roleProfiles[normalizedEmail] = parsed;
          return parsed;
        }
      } catch (error) { /* ignore malformed cache */ }
    }
  }
  const properties = PropertiesService.getScriptProperties();
  if (getEmailList_(properties.getProperty('ADMIN_EMAILS')).indexOf(normalizedEmail) !== -1) {
    const adminProfile = { role: 'ADMIN', roleId: '' };
    if (REQUEST_MEMO_) REQUEST_MEMO_.roleProfiles[normalizedEmail] = adminProfile;
    if (cache) cache.put(roleCacheKey, JSON.stringify(adminProfile), 60);
    return adminProfile;
  }

  const spreadsheetId = properties.getProperty('MASTER_SPREADSHEET_ID');
  if (spreadsheetId) {
    const spreadsheet = (REQUEST_MEMO_ && REQUEST_MEMO_.spreadsheet) || SpreadsheetApp.openById(spreadsheetId);
    if (REQUEST_MEMO_) REQUEST_MEMO_.spreadsheet = spreadsheet;
    const users = spreadsheet.getSheetByName('Users');
    const roles = spreadsheet.getSheetByName('Roles');
    if (users && roles && users.getLastRow() > 1 && roles.getLastRow() > 1) {
      const userHeaders = getHeaderMap_(users);
      const userRows = typeof readSheetRowsMemo_ === 'function'
        ? readSheetRowsMemo_(users, 'Users')
        : users.getRange(2, 1, users.getLastRow() - 1, users.getLastColumn()).getValues();
      const user = userRows.filter(function (row) {
        return String(row[userHeaders.Email - 1]).trim().toLowerCase() === normalizedEmail;
      })[0];
      if (user) {
        const status = String(user[userHeaders.Status - 1] || '').toUpperCase();
        if (status !== 'ACTIVE') throw new Error('This ERP user account is not active.');
        const roleId = String(user[userHeaders.Role_ID - 1] || '');
        const roleHeaders = getHeaderMap_(roles);
        const roleRows = typeof readSheetRowsMemo_ === 'function'
          ? readSheetRowsMemo_(roles, 'Roles')
          : roles.getRange(2, 1, roles.getLastRow() - 1, roles.getLastColumn()).getValues();
        const role = roleRows.filter(function (row) {
          return String(row[roleHeaders.ID - 1]) === roleId
            && String(row[roleHeaders.Status - 1] || '').toUpperCase() === 'ACTIVE';
        })[0];
        if (!role) throw new Error('This ERP user is assigned to a missing or inactive role.');
        const profile = {
          role: String(role[roleHeaders.Role_Name - 1]).trim().toUpperCase().replace(/[\s-]+/g, '_'),
          roleId: roleId,
        };
        if (REQUEST_MEMO_) REQUEST_MEMO_.roleProfiles[normalizedEmail] = profile;
        if (cache) cache.put(roleCacheKey, JSON.stringify(profile), 60);
        return profile;
      }
    }
  }

  if (getEmailList_(properties.getProperty('SUPERVISOR_EMAILS')).indexOf(normalizedEmail) !== -1) {
    const profile = { role: 'SUPERVISOR', roleId: '' };
    if (REQUEST_MEMO_) REQUEST_MEMO_.roleProfiles[normalizedEmail] = profile;
    if (cache) cache.put(roleCacheKey, JSON.stringify(profile), 60);
    return profile;
  }
  if (getEmailList_(properties.getProperty('EMPLOYEE_EMAILS')).indexOf(normalizedEmail) !== -1) {
    const profile = { role: 'EMPLOYEE', roleId: '' };
    if (REQUEST_MEMO_) REQUEST_MEMO_.roleProfiles[normalizedEmail] = profile;
    if (cache) cache.put(roleCacheKey, JSON.stringify(profile), 60);
    return profile;
  }
  throw new Error('This email is not assigned to an active ERP user.');
}

function getRole_(email) {
  return getRoleProfile_(email).role;
}

function getEmailList_(value) {
  if (!value) return [];
  return value.split(/[,\n;]/).map(function (email) {
    return email.trim().toLowerCase();
  }).filter(function (email) {
    return email.length > 0;
  });
}

function requireAdmin_() {
  const email = getIdentity_();
  if (getRole_(email) !== 'ADMIN') throw new Error('Administrator access is required for this operation.');
  return email;
}

function requireModuleAccess_(moduleName, operation) {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  const permissions = getPermissionSnapshot_(profile);
  if (!permissions[operation] || permissions[operation].indexOf(moduleName) === -1) {
    throw new Error('Your role is not permitted to ' + operation + ' ' + moduleName + '.');
  }
  return { email: email, role: profile.role, roleId: profile.roleId };
}

function getPermissionSnapshot_(profile) {
  const modules = Object.keys(DATA_SCHEMAS).filter(function (name) {
    return name !== 'File_Metadata';
  });
  if (profile.role === 'ADMIN') {
    const writableModules = modules.filter(function (name) {
      return ['Audit_Logs', 'Inventory', 'Product_Images'].indexOf(name) === -1;
    });
    return {
      read: modules.slice(),
      create: writableModules.slice(),
      update: writableModules.slice(),
      write: writableModules.slice(),
      approve: modules.slice(),
      upload: modules.slice(),
    };
  }

  if (profile.roleId) {
    const permMemoKey = profile.role + ':' + profile.roleId;
    if (REQUEST_MEMO_ && REQUEST_MEMO_.permissions && REQUEST_MEMO_.permissions[permMemoKey]) {
      return REQUEST_MEMO_.permissions[permMemoKey];
    }
    const cache = getScriptCacheSafe_();
    const roleEpoch = cache ? (cache.get('erp-role-epoch') || '0') : '0';
    const permCacheKey = 'erp-perms:' + roleEpoch + ':' + profile.role + ':' + profile.roleId;
    if (cache) {
      const cachedPerms = cache.get(permCacheKey);
      if (cachedPerms) {
        try {
          const parsedPerms = JSON.parse(cachedPerms);
          if (parsedPerms && Array.isArray(parsedPerms.read)) {
            if (REQUEST_MEMO_ && REQUEST_MEMO_.permissions) REQUEST_MEMO_.permissions[permMemoKey] = parsedPerms;
            return parsedPerms;
          }
        } catch (error) { /* ignore malformed cache */ }
      }
    }
    const permissionSheet = getSpreadsheet_().getSheetByName('Permissions');
    if (permissionSheet && permissionSheet.getLastRow() > 1) {
      const headers = getHeaderMap_(permissionSheet);
      const rows = typeof readSheetRowsMemo_ === 'function'
        ? readSheetRowsMemo_(permissionSheet, 'Permissions')
        : permissionSheet.getRange(2, 1, permissionSheet.getLastRow() - 1, permissionSheet.getLastColumn()).getValues();
      const roleRows = rows.filter(function (row) {
        return String(row[headers.Role_ID - 1]) === profile.roleId;
      });
      if (roleRows.length) {
        const result = { read: [], create: [], update: [], write: [], approve: [], upload: [] };
        roleRows.forEach(function (row) {
          const moduleName = String(row[headers.Module_Name - 1]);
          if (modules.indexOf(moduleName) === -1) return;
          if (isPermissionEnabled_(row, headers.Can_Read)) result.read.push(moduleName);
          if (isPermissionEnabled_(row, headers.Can_Create)) result.create.push(moduleName);
          if (isPermissionEnabled_(row, headers.Can_Update)) result.update.push(moduleName);
          if (isPermissionEnabled_(row, headers.Can_Create) || isPermissionEnabled_(row, headers.Can_Update)) result.write.push(moduleName);
          if (isPermissionEnabled_(row, headers.Can_Approve)) result.approve.push(moduleName);
          if (isPermissionEnabled_(row, headers.Can_Upload) || isPermissionEnabled_(row, headers.Can_Create)) result.upload.push(moduleName);
        });
        const restricted = applyRoleModuleRestrictions_(profile, result);
        if (REQUEST_MEMO_ && REQUEST_MEMO_.permissions) REQUEST_MEMO_.permissions[permMemoKey] = restricted;
        if (cache) cache.put(permCacheKey, JSON.stringify(restricted), 60);
        return restricted;
      }
    }
  }

  const rawPolicy = PropertiesService.getScriptProperties().getProperty('ROLE_PERMISSIONS_JSON');
  let policy = {};
  if (rawPolicy) {
    try {
      policy = JSON.parse(rawPolicy);
    } catch (error) {
      throw new Error('ROLE_PERMISSIONS_JSON is invalid JSON: ' + error.message);
    }
  }
  const rolePolicy = policy[profile.role] || getDefaultRolePolicy_(profile.role);
  const result = { read: [], create: [], update: [], write: [], approve: [], upload: [] };
  Object.keys(result).forEach(function (operation) {
    let grants = rolePolicy[operation];
    if ((operation === 'create' || operation === 'update') && !Array.isArray(grants)) {
      grants = rolePolicy.write;
    }
    if (operation === 'write' && !Array.isArray(grants)) {
      grants = (Array.isArray(rolePolicy.create) ? rolePolicy.create : [])
        .concat(Array.isArray(rolePolicy.update) ? rolePolicy.update : []);
    }
    if (Array.isArray(grants)) {
      result[operation] = grants.indexOf('*') === -1
        ? grants.filter(function (moduleName) { return modules.indexOf(moduleName) !== -1; })
        : modules.slice();
    }
  });
  result.write = result.write.concat(result.create, result.update).filter(function (name, index, list) {
    return list.indexOf(name) === index;
  });
  return applyRoleModuleRestrictions_(profile, result);
}

function applySupervisorModuleRestrictions_(profile, permissions) {
  if (profile.role !== 'SUPERVISOR') return permissions;
  const supervisorAllowedModules = [
    'Production_Plans', 'Production_Batches', 'Production_Entries', 'Machines',
    'QC_Inspections', 'QC_Rejections', 'Inventory', 'Inventory_Transactions',
    'Stock_Transfers', 'Raw_Materials', 'Cutting_Entries', 'Dispatch', 'Returns',
    'Daily_Reports',
  ];
  const supervisorReadOnlyModules = ['Production_Plans', 'Production_Batches', 'Machines'];
  Object.keys(permissions).forEach(function (operation) {
    permissions[operation] = permissions[operation].filter(function (moduleName) {
      return supervisorAllowedModules.indexOf(moduleName) !== -1
        && (['create', 'update', 'write'].indexOf(operation) === -1
          || supervisorReadOnlyModules.indexOf(moduleName) === -1);
    });
  });
  return permissions;
}

function applyRoleModuleRestrictions_(profile, permissions) {
  applySupervisorModuleRestrictions_(profile, permissions);
  Object.keys(permissions).forEach(function (operation) {
    if (profile.role === 'BACK_OFFICE') {
      const allowedModules = getBackOfficeModules_();
      permissions[operation] = permissions[operation].filter(function (moduleName) {
        if (allowedModules.indexOf(moduleName) === -1) return false;
        if (['create', 'update', 'write'].indexOf(operation) === -1) return true;
        if (moduleName === 'Inventory' || moduleName === 'Machines') return false;
        return operation !== 'update' || moduleName !== 'Inventory_Transactions';
      });
    }
    if (profile.role !== 'ADMIN') {
      permissions[operation] = permissions[operation].filter(function (moduleName) {
        return moduleName !== 'Sales_Targets' && moduleName !== 'Attendance';
      });
      if (['create', 'update', 'write'].indexOf(operation) !== -1) {
        permissions[operation] = permissions[operation].filter(function (moduleName) {
          if (['Users', 'Roles', 'Permissions', 'Audit_Logs'].indexOf(moduleName) !== -1) return false;
          if (profile.role !== 'SUPERVISOR' && moduleName === 'Inventory') return false;
          if (profile.role !== 'SUPERVISOR' && operation === 'update' && moduleName === 'Inventory_Transactions') return false;
          return true;
        });
      }
    }
    if (isEcommerceExecutiveRole_(profile.role)) {
      permissions[operation] = ['read', 'create', 'update', 'write'].indexOf(operation) !== -1
        ? ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items']
        : [];
    }
    if (String(profile.role || '').toUpperCase().replace(/[\s-]+/g, '_').indexOf('SALES') === 0) {
      permissions[operation] = permissions[operation].filter(function (moduleName) {
        return moduleName !== 'D2C_Orders';
      });
    }
  });
  return permissions;
}

function getBackOfficeModules_() {
  return [
    'Production_Plans', 'Production_Batches', 'Production_Entries', 'Cutting_Entries',
    'Machines', 'QC_Inspections', 'QC_Rejections', 'Inventory', 'Inventory_Transactions',
    'Stock_Transfers', 'Raw_Materials', 'Suppliers', 'Purchase_Orders', 'GRN'
  ];
}

function isSalesTargetRole_(role) {
  return isEcommerceExecutiveRole_(role) || String(role || '').indexOf('SALES') === 0;
}

function canReadProductCatalogCards_(profile, permissions) {
  return permissions.read.indexOf('Products') !== -1 || isSalesTargetRole_(profile.role);
}

function canReadProductImagePreviews_(profile, permissions) {
  const canReadCatalog = permissions.read.indexOf('Products') !== -1 || isSalesTargetRole_(profile.role);
  const canReadPicker = ['Production_Entries', 'Cutting_Entries', 'Product_Listings', 'Sales_Order_Items']
    .some(function (moduleName) { return permissions.read.indexOf(moduleName) !== -1; });
  const canCreatePicker = ['Sales_Order_Items', 'Inventory_Transactions']
    .some(function (moduleName) { return permissions.create.indexOf(moduleName) !== -1; });
  return canReadCatalog || canReadPicker || canCreatePicker;
}

function requireProductImagePreviewAccess_(purpose) {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  const permissions = getPermissionSnapshot_(profile);
  const hasProductRead = permissions.read.indexOf('Products') !== -1;
  if (hasProductRead || (String(purpose || '').trim().toLowerCase() === 'product'
    && canReadProductImagePreviews_(profile, permissions))) {
    return { email: email, role: profile.role, roleId: profile.roleId };
  }
  throw new Error('Your role is not permitted to view this product image.');
}

function canReadProductLabelDownloads_(profile, permissions) {
  return profile.role === 'SUPERVISOR' || permissions.read.indexOf('Product_Listings') !== -1;
}

function requireProductLabelReadAccess_() {
  const email = getIdentity_();
  const profile = getRoleProfile_(email);
  const permissions = getPermissionSnapshot_(profile);
  if (!canReadProductLabelDownloads_(profile, permissions)) {
    throw new Error('Your role is not permitted to view product label downloads.');
  }
  return { email: email, role: profile.role, roleId: profile.roleId };
}

function isEcommerceExecutiveRole_(role) {
  return role === 'ECOMMERCE_EXECUTIVE' || role === 'E_COMMERCE_EXECUTIVE';
}

function getDefaultRolePolicy_(role) {
  const r = String(role || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (r === 'BACK_OFFICE') {
    const operationalModules = getBackOfficeModules_();
    const writableModules = [
      'Production_Plans', 'Production_Batches', 'Production_Entries', 'Cutting_Entries',
      'QC_Inspections', 'QC_Rejections', 'Inventory_Transactions', 'Stock_Transfers',
      'Raw_Materials', 'Suppliers', 'Purchase_Orders', 'GRN'
    ];
    const updatableModules = writableModules.filter(function (moduleName) {
      return moduleName !== 'Inventory_Transactions';
    });
    return {
      read: operationalModules,
      create: writableModules,
      update: updatableModules,
      write: writableModules,
      approve: [],
      upload: []
    };
  }
  if (r === 'SUPERVISOR') {
    const operationalModules = [
      'Production_Plans', 'Production_Batches', 'Production_Entries', 'Machines',
      'QC_Inspections', 'QC_Rejections', 'Inventory', 'Inventory_Transactions',
      'Stock_Transfers', 'Raw_Materials', 'Cutting_Entries', 'Dispatch', 'Returns',
      'Daily_Reports',
    ];
    return {
      read: operationalModules,
      create: operationalModules,
      update: operationalModules,
      write: operationalModules,
      approve: ['Approvals', 'Returns'],
      upload: ['Design_Tasks', 'Daily_Reports', 'Products']
    };
  }
  if (r === 'EMPLOYEE') {
    const employeeModules = ['Tasks', 'Daily_Reports', 'Notifications'];
    return {
      read: employeeModules,
      create: employeeModules,
      update: ['Tasks', 'Daily_Reports'],
      write: ['Tasks', 'Daily_Reports'],
      approve: [],
      upload: []
    };
  }
  if (isEcommerceExecutiveRole_(r) || r.indexOf('ECOMMERCE') === 0 || r.indexOf('E_COMMERCE') === 0) {
    const orderModules = ['D2C_Orders', 'Marketplace_Orders', 'Sales_Order_Items'];
    return {
      read: orderModules,
      create: orderModules,
      update: orderModules,
      write: orderModules,
      approve: [],
      upload: []
    };
  }
  if (r === 'WORKER' || r.indexOf('WORKER_') === 0 || r === 'OPERATOR' || r.indexOf('OPERATOR_') === 0 || r === 'KARIGAR' || r.indexOf('KARIGAR_') === 0) {
    const readable = ['Production_Bundles', 'Production_Entries', 'Cutting_Entries', 'Machines', 'Machine_Maintenance', 'Raw_Materials', 'Tasks', 'Daily_Reports', 'Notifications'];
    const creatable = ['Production_Entries', 'Cutting_Entries', 'Machine_Maintenance', 'Daily_Reports'];
    const updatable = ['Tasks', 'Daily_Reports', 'Notifications'];
    return {
      read: readable,
      create: creatable,
      update: updatable,
      write: creatable.concat(updatable),
      approve: [],
      upload: []
    };
  }
  if (r === 'ACCOUNTANT' || r.indexOf('ACCOUNT') === 0) {
    const readable = [
      'Finance', 'Expenses', 'Settlements', 'Purchase_Orders', 'Purchase_Returns',
      'Suppliers', 'Customers', 'Quotations', 'Sales_Orders', 'D2C_Orders',
      'Marketplace_Orders', 'B2B_Orders', 'Sales_Order_Items', 'Reports', 'Daily_Reports',
    ];
    const writable = ['Finance', 'Expenses', 'Settlements', 'Purchase_Orders', 'Purchase_Returns', 'Daily_Reports'];
    return {
      read: readable,
      create: writable,
      update: writable,
      write: writable,
      approve: [],
      upload: ['Finance', 'Expenses', 'Purchase_Orders']
    };
  }
  if (r === 'SALES' || r.indexOf('SALES') === 0) {
    const readable = [
      'Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders',
      'Marketplace_Orders', 'Sales_Order_Items', 'Tasks',
      'Daily_Reports', 'Notifications',
    ];
    const writable = ['Leads', 'Customers', 'Quotations', 'Sales_Orders', 'B2B_Orders', 'Marketplace_Orders', 'Sales_Order_Items', 'Tasks', 'Daily_Reports'];
    return {
      read: readable,
      create: writable,
      update: writable,
      write: writable,
      approve: [],
      upload: ['Quotations']
    };
  }
  if (r === 'STORE_MANAGER' || r.indexOf('STORE') === 0 || r === 'INVENTORY_MANAGER' || r.indexOf('INVENTORY') === 0 || r.indexOf('WAREHOUSE') === 0) {
    const readable = [
      'Inventory', 'Inventory_Transactions', 'Stock_Transfers', 'Raw_Materials',
      'Suppliers', 'Purchase_Orders', 'GRN', 'Purchase_Returns', 'Dispatch',
      'Returns', 'Production_Bundles', 'Products', 'Daily_Reports', 'Notifications',
    ];
    const creatable = ['Inventory_Transactions', 'Stock_Transfers', 'Raw_Materials', 'GRN', 'Purchase_Returns', 'Dispatch', 'Returns', 'Daily_Reports'];
    const updatable = creatable.filter(function (name) { return name !== 'Inventory_Transactions'; });
    return {
      read: readable,
      create: creatable,
      update: updatable,
      write: creatable,
      approve: [],
      upload: ['GRN', 'Dispatch', 'Returns']
    };
  }
  return {};
}

function isPermissionEnabled_(row, column) {
  if (!column) return false;
  const value = row[column - 1];
  return value === true || String(value).toUpperCase() === 'TRUE' || String(value) === '1';
}

function getEmployeeId_(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (REQUEST_MEMO_ && REQUEST_MEMO_.employeeIds[normalizedEmail]) {
    return REQUEST_MEMO_.employeeIds[normalizedEmail];
  }
  const cache = getScriptCacheSafe_();
  const empEpoch = cache ? (cache.get('erp-emp-epoch') || '0') : '0';
  const empCacheKey = 'erp-empid:' + empEpoch + ':' + normalizedEmail;
  if (cache) {
    const cachedId = cache.get(empCacheKey);
    if (cachedId) {
      if (REQUEST_MEMO_) REQUEST_MEMO_.employeeIds[normalizedEmail] = cachedId;
      return cachedId;
    }
  }
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('MASTER_SPREADSHEET_ID');
  if (spreadsheetId) {
    const spreadsheet = (REQUEST_MEMO_ && REQUEST_MEMO_.spreadsheet) || SpreadsheetApp.openById(spreadsheetId);
    if (REQUEST_MEMO_) REQUEST_MEMO_.spreadsheet = spreadsheet;
    const sheet = spreadsheet.getSheetByName('Employees');
    if (sheet && sheet.getLastRow() > 1) {
      const columns = getHeaderMap_(sheet);
      if (columns.Email && columns.ID) {
        const values = typeof readSheetRowsMemo_ === 'function'
          ? readSheetRowsMemo_(sheet, 'Employees')
          : sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
        for (let index = 0; index < values.length; index += 1) {
          if (String(values[index][columns.Email - 1]).trim().toLowerCase() === normalizedEmail) {
            const employeeId = String(values[index][columns.ID - 1]);
            if (REQUEST_MEMO_) REQUEST_MEMO_.employeeIds[normalizedEmail] = employeeId;
            if (cache) cache.put(empCacheKey, employeeId, 120);
            return employeeId;
          }
        }
      }
    }
  }
  if (REQUEST_MEMO_) REQUEST_MEMO_.employeeIds[normalizedEmail] = normalizedEmail;
  if (cache) cache.put(empCacheKey, normalizedEmail, 60);
  return normalizedEmail;
}

function requireRecordExists_(sheetName, recordId) {
  if (!recordId) throw new Error('A related record ID is required.');
  const sheet = getDataSheet_(sheetName);
  if (!findRowById_(sheet, String(recordId))) {
    throw new Error('Related record ' + recordId + ' does not exist in ' + sheetName + '.');
  }
}

function validateRelatedIds_(sheetName, record) {
  Object.keys(RELATED_ID_FIELDS).forEach(function (field) {
    const value = record[field];
    if (value === undefined || value === null || value === '') return;
    RELATED_ID_FIELDS[field].forEach(function (relatedSheet) {
      if (DATA_SCHEMAS[sheetName].indexOf(field) !== -1) requireRecordExists_(relatedSheet, value);
    });
  });

  if (record.Order_ID) {
    const allowedOrderSheets = record.Order_Module ? [normalizeModuleName_(record.Order_Module)] : ORDER_SHEETS;
    const validOrderSheet = allowedOrderSheets.some(function (orderSheet) {
      if (ORDER_SHEETS.indexOf(orderSheet) === -1) {
        throw new Error('Order_Module must be one of: ' + ORDER_SHEETS.join(', ') + '.');
      }
      const sheet = getDataSheet_(orderSheet);
      return Boolean(findRowById_(sheet, String(record.Order_ID)));
    });
    if (!validOrderSheet) throw new Error('The linked order ID does not exist.');
  }
}

function normalizeModuleName_(moduleName) {
  const key = String(moduleName || '').toLowerCase().replace(/[\s_-]/g, '');
  const match = Object.keys(DATA_SCHEMAS).filter(function (name) {
    return name.toLowerCase().replace(/[\s_-]/g, '') === key;
  })[0];
  if (!match || match === 'File_Metadata') {
    throw new Error('Invalid or unavailable ERP module: ' + moduleName);
  }
  return match;
}
