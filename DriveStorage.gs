function setupMainDriveFolder() {
  requireAdmin_();
  const folder = getOrCreateRootFolder_();
  return { folderId: folder.getId(), name: folder.getName(), url: folder.getUrl() };
}

function getOrCreateRootFolder_() {
  const folders = DriveApp.getFoldersByName(STORAGE_CONFIG.rootFolderName);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(STORAGE_CONFIG.rootFolderName);
}

function setupDriveSubfolders() {
  requireAdmin_();
  const root = getOrCreateRootFolder_();
  const created = [];
  STORAGE_CONFIG.folders.forEach(function (name) {
    const matches = root.getFoldersByName(name);
    if (matches.hasNext()) return;
    root.createFolder(name);
    created.push(name);
  });
  return { rootFolderId: root.getId(), foldersCreated: created };
}

function uploadFile(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Upload metadata is required.');
  const moduleName = normalizeModuleName_(payload.recordModule);
  const identity = requireModuleAccess_(moduleName, 'upload');
  requireRecordExists_(moduleName, String(payload.recordId || ''));
  if (typeof payload.base64Data !== 'string' || !payload.base64Data) throw new Error('A base64Data file payload is required.');
  if (payload.base64Data.length > Math.ceil(STORAGE_CONFIG.maxUploadBytes * 4 / 3) + 8) {
    throw new Error('Files larger than 25 MB are not accepted.');
  }

  const mimeType = String(payload.mimeType || '').toLowerCase();
  const purpose = String(payload.purpose || '').trim().toLowerCase();
  const isPlatformLabel = moduleName === 'Product_Listings' && purpose === 'platform-label';
  if (isPlatformLabel && mimeType !== 'application/pdf') {
    throw new Error('Official platform labels must be uploaded as PDF files.');
  }
  const mediaType = getMediaType_(mimeType);
  if (moduleName === 'Product_Categories' && purpose === 'category' && mediaType !== 'IMAGE') {
    throw new Error('Product category images must be image files.');
  }
  const fileName = sanitizeFileName_(payload.fileName);
  const bytes = Utilities.base64Decode(payload.base64Data);
  if (!bytes.length || bytes.length > STORAGE_CONFIG.maxUploadBytes) {
    throw new Error('File size must be between 1 byte and 25 MB.');
  }
  if (isPlatformLabel) {
    const pdfSignature = String.fromCharCode.apply(null, bytes.slice(0, 5));
    if (bytes.length > 2.5 * 1024 * 1024) throw new Error('Official platform PDFs are limited to 2.5 MB.');
    if (pdfSignature !== '%PDF-') throw new Error('The uploaded official platform label is not a valid PDF.');
  }

  const root = getOrCreateRootFolder_();
  const route = resolveUploadRoute_(moduleName, mediaType, payload.purpose);
  const targetFolder = getOrCreateUploadFolder_(root, route);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let driveFile = null;
  let attachmentRow = 0;
  let imageRow = 0;
  let imageSheet = null;
  let attachmentSheet = null;
  try {
    const attachmentId = Utilities.getUuid();
    const designVersion = moduleName === 'Design_Tasks'
      ? getNextDesignVersion_(String(payload.recordId))
      : { version: '', supersedesId: '' };
    attachmentSheet = getDataSheet_('File_Metadata');
    const idempotencyKey = String(payload.idempotencyKey || '');
    if (idempotencyKey) {
      const attachmentHeaders = getHeaderMap_(attachmentSheet);
      const existingKeys = attachmentSheet.getLastRow() < 2
        ? []
        : attachmentSheet.getRange(2, attachmentHeaders.Idempotency_Key, attachmentSheet.getLastRow() - 1, 1).getValues();
      if (existingKeys.some(function (row) { return String(row[0]) === idempotencyKey; })) {
        throw new Error('This upload idempotency key has already been used.');
      }
    }
    driveFile = targetFolder.createFile(blob);
    const attachment = {
      ID: attachmentId,
      Created_At: new Date(),
      Updated_At: new Date(),
      Employee_ID: getEmployeeId_(identity.email),
      Record_Module: moduleName,
      Record_ID: String(payload.recordId),
      File_ID: driveFile.getId(),
      Folder_ID: targetFolder.getId(),
      Folder_Name: route.folderName + (route.mediaSubfolder ? '/' + route.mediaSubfolder : ''),
      File_Name: fileName,
      MIME_Type: mimeType,
      Media_Type: mediaType,
      Size_Bytes: bytes.length,
      Drive_URL: driveFile.getUrl(),
      Preview_URL: mediaType === 'IMAGE'
        ? getDriveImagePreviewUrl_(driveFile.getId())
        : mediaType === 'VIDEO'
          ? 'https://drive.google.com/file/d/' + driveFile.getId() + '/preview'
          : '',
      Purpose: String(payload.purpose || ''),
      Version_Number: designVersion.version,
      Supersedes_Metadata_ID: designVersion.supersedesId,
      Idempotency_Key: idempotencyKey,
    };

    attachmentRow = appendObjectRow_(attachmentSheet, attachment);
    if (moduleName === 'Products' && mediaType === 'IMAGE') {
      imageSheet = getDataSheet_('Product_Images');
      imageRow = appendObjectRow_(imageSheet, {
        ID: attachmentId,
        Created_At: attachment.Created_At,
        Updated_At: attachment.Updated_At,
        Employee_ID: attachment.Employee_ID,
        Product_ID: String(payload.recordId),
        File_Metadata_ID: attachmentId,
        File_ID: driveFile.getId(),
        Folder_ID: targetFolder.getId(),
        File_Name: fileName,
        MIME_Type: mimeType,
        Size_Bytes: bytes.length,
        Drive_URL: driveFile.getUrl(),
        Purpose: attachment.Purpose,
        Version_Number: '',
      });
    }
    if (moduleName === 'Platform_Assets') {
      updatePlatformAssetFile_(String(payload.recordId), driveFile, targetFolder, mimeType);
    }
    bumpDataRevision_('File_Metadata');
    if (moduleName === 'Products' && mediaType === 'IMAGE') bumpDataRevision_('Product_Images');
    appendAuditLog_(identity.email, 'UPLOAD', moduleName, String(payload.recordId), null, attachment);
    return attachment;
  } catch (error) {
    if (imageRow && imageSheet) imageSheet.deleteRow(imageRow);
    if (attachmentRow && attachmentSheet) attachmentSheet.deleteRow(attachmentRow);
    if (driveFile) driveFile.setTrashed(true);
    throw new Error('Upload was not saved to the database: ' + error.message);
  } finally {
    lock.releaseLock();
  }
}

function getDriveImagePreviewUrl_(fileId) {
  return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(String(fileId)) + '&sz=w480';
}

function appendObjectRow_(sheet, record) {
  const headers = getHeaderMap_(sheet);
  const row = sheet.getLastRow() + 1;
  sheet.appendRow(Object.keys(headers).map(function (header) {
    return record[header] === undefined ? '' : safeSheetValue_(record[header]);
  }));
  return row;
}

function updatePlatformAssetFile_(assetId, file, folder, mimeType) {
  const sheet = getDataSheet_('Platform_Assets');
  const headers = getHeaderMap_(sheet);
  const row = findRowById_(sheet, assetId);
  if (!row) throw new Error('Platform asset record was not found.');
  const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  const updates = {
    File_ID: file.getId(),
    Folder_ID: folder.getId(),
    MIME_Type: mimeType,
    Status: 'ACTIVE',
    Updated_At: new Date(),
  };
  Object.keys(updates).forEach(function (field) {
    if (headers[field]) values[headers[field] - 1] = updates[field];
  });
  sheet.getRange(row, 1, 1, values.length).setValues([values]);
}

function getMediaType_(mimeType) {
  if (/^image\/[a-z0-9.+-]+$/.test(mimeType)) return 'IMAGE';
  if (/^video\/[a-z0-9.+-]+$/.test(mimeType)) return 'VIDEO';
  if (MIME_TYPES[mimeType]) return 'DOCUMENT';
  throw new Error('Unsupported file type. Upload an image, video, PDF, Office document, TXT, RTF, or CSV file.');
}

function sanitizeFileName_(name) {
  const safeName = String(name || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!safeName) throw new Error('A valid file name is required.');
  return safeName.substring(0, 180);
}

function resolveUploadRoute_(moduleName, mediaType, purpose) {
  const mediaSubfolder = mediaType.charAt(0) + mediaType.slice(1).toLowerCase() + 's';
  const other = { folderName: '17_OTHER_ATTACHMENTS', mediaSubfolder: mediaSubfolder };
  if (moduleName === 'Product_Listings' && String(purpose || '').trim().toLowerCase() === 'platform-label') {
    return { folderName: '12_SHIPPING_LABELS', mediaSubfolder: 'Platform_PDFs' };
  }
  if (moduleName === 'Product_Categories'
    && mediaType === 'IMAGE'
    && String(purpose || '').trim().toLowerCase() === 'category') {
    return { folderName: '17_OTHER_ATTACHMENTS', mediaSubfolder: 'Category_Images' };
  }
  const routes = {
    Products: {
      IMAGE: String(purpose || '').toLowerCase() === 'listing'
        ? { folderName: '02_PRODUCT_LISTING_IMAGES' }
        : { folderName: '01_PRODUCT_IMAGES' },
      VIDEO: { folderName: '03_PRODUCT_VIDEOS' },
    },
    Platform_Assets: { IMAGE: { folderName: '04_PLATFORM_LOGOS' } },
    Raw_Materials: { IMAGE: { folderName: '05_RAW_MATERIAL_IMAGES' } },
    Production_Plans: { IMAGE: { folderName: '06_PRODUCTION_BATCH_IMAGES' } },
    Production_Batches: { IMAGE: { folderName: '06_PRODUCTION_BATCH_IMAGES' } },
    Production_Entries: { IMAGE: { folderName: '06_PRODUCTION_BATCH_IMAGES' } },
    QC_Inspections: { IMAGE: { folderName: '07_QC_IMAGES' } },
    Design_Tasks: {
      IMAGE: { folderName: '08_DESIGNER_UPLOADS', mediaSubfolder: 'Images' },
      VIDEO: { folderName: '08_DESIGNER_UPLOADS', mediaSubfolder: 'Videos' },
      DOCUMENT: { folderName: '08_DESIGNER_UPLOADS', mediaSubfolder: 'Documents' },
    },
    Social_Media_Plans: {
      IMAGE: { folderName: '09_SOCIAL_MEDIA_CREATIVES' },
      VIDEO: { folderName: '10_SOCIAL_MEDIA_VIDEOS' },
    },
    Dispatch: {
      IMAGE: { folderName: '12_SHIPPING_LABELS', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '12_SHIPPING_LABELS', mediaSubfolder: 'Documents' },
    },
    Purchase_Orders: {
      IMAGE: { folderName: '11_INVOICES', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '11_INVOICES', mediaSubfolder: 'Documents' },
    },
    GRN: {
      IMAGE: { folderName: '11_INVOICES', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '11_INVOICES', mediaSubfolder: 'Documents' },
    },
    Finance: {
      IMAGE: { folderName: '11_INVOICES', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '11_INVOICES', mediaSubfolder: 'Documents' },
    },
    Expenses: {
      IMAGE: { folderName: '11_INVOICES', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '11_INVOICES', mediaSubfolder: 'Documents' },
    },
    Settlements: {
      IMAGE: { folderName: '11_INVOICES', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '11_INVOICES', mediaSubfolder: 'Documents' },
    },
    Suppliers: {
      IMAGE: { folderName: '13_SUPPLIER_DOCUMENTS', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '13_SUPPLIER_DOCUMENTS', mediaSubfolder: 'Documents' },
    },
    Employees: {
      IMAGE: { folderName: '14_EMPLOYEE_DOCUMENTS', mediaSubfolder: 'Images' },
      DOCUMENT: { folderName: '14_EMPLOYEE_DOCUMENTS', mediaSubfolder: 'Documents' },
    },
    Returns: { IMAGE: { folderName: '15_RETURN_IMAGES' } },
    Daily_Reports: { DOCUMENT: { folderName: '16_REPORT_EXPORTS' } },
    Reports: { DOCUMENT: { folderName: '16_REPORT_EXPORTS' } },
  };
  return routes[moduleName] && routes[moduleName][mediaType]
    ? routes[moduleName][mediaType]
    : other;
}

function getOrCreateUploadFolder_(root, route) {
  let folder = getChildFolder_(root, route.folderName);
  if (route.mediaSubfolder) folder = getChildFolder_(folder, route.mediaSubfolder);
  return folder;
}

function getChildFolder_(parent, name) {
  const matches = parent.getFoldersByName(name);
  return matches.hasNext() ? matches.next() : parent.createFolder(name);
}

function getNextDesignVersion_(designTaskId) {
  const sheet = getDataSheet_('File_Metadata');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return { version: 1, supersedesId: '' };
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  let latestVersion = 0;
  let latestId = '';
  rows.forEach(function (row) {
    if (row[headers.Record_Module - 1] !== 'Design_Tasks'
      || String(row[headers.Record_ID - 1]) !== designTaskId) return;
    const version = Number(row[headers.Version_Number - 1]) || 0;
    if (version > latestVersion) {
      latestVersion = version;
      latestId = row[headers.ID - 1];
    }
  });
  return { version: latestVersion + 1, supersedesId: latestId };
}

function searchFiles(options) {
  const settings = options || {};
  const moduleName = normalizeModuleName_(settings.recordModule);
  requireModuleAccess_(moduleName, 'read');
  const recordId = settings.recordId ? String(settings.recordId) : '';
  if (recordId) requireRecordExists_(moduleName, recordId);
  const query = String(settings.query || '').trim();
  const offset = Math.max(0, Number(settings.offset) || 0);
  const limit = Math.min(100, Math.max(1, Number(settings.limit) || 50));
  const sheet = getDataSheet_('File_Metadata');
  const headers = getHeaderMap_(sheet);
  if (sheet.getLastRow() < 2) return { records: [], offset: offset, limit: limit, total: 0 };
  let matches = sheet.getRange(2, headers.Record_Module, sheet.getLastRow() - 1, 1)
    .createTextFinder(moduleName)
    .matchEntireCell(true)
    .findAll()
    .map(function (range) { return range.getRow(); });
  if (recordId) {
    const recordRows = {};
    sheet.getRange(2, headers.Record_ID, sheet.getLastRow() - 1, 1)
      .createTextFinder(recordId)
      .matchEntireCell(true)
      .findAll()
      .forEach(function (range) { recordRows[range.getRow()] = true; });
    matches = matches.filter(function (row) { return recordRows[row]; });
  }
  if (query) {
    const fileRows = {};
    sheet.getRange(2, headers.File_Name, sheet.getLastRow() - 1, 1)
      .createTextFinder(query)
      .matchCase(false)
      .findAll()
      .forEach(function (range) { fileRows[range.getRow()] = true; });
    matches = matches.filter(function (row) { return fileRows[row]; });
  }
  matches.sort(function (a, b) { return a - b; });
  const rows = readRowsByIndexes_(sheet, matches.slice(offset, offset + limit), headers);
  return {
    records: rows.map(function (row) { return rowToRecord_(row, headers); }),
    offset: offset,
    limit: limit,
    total: matches.length,
  };
}

function findMetadataRowByFileId_(sheet, headers, fileId) {
  if (!sheet || !headers.File_ID || sheet.getLastRow() < 2) return null;
  const target = String(fileId);
  const range = sheet.getRange(2, headers.File_ID, sheet.getLastRow() - 1, 1);
  if (typeof range.createTextFinder === 'function') {
    const match = range.createTextFinder(target).matchEntireCell(true).matchCase(true).findNext();
    if (!match) return null;
    return sheet.getRange(match.getRow(), 1, 1, sheet.getLastColumn()).getValues()[0];
  }
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  return rows.filter(function (values) {
    return String(values[headers.File_ID - 1]) === target;
  })[0] || null;
}

function getAuthorizedFilePreview(fileId) {
  if (!fileId) throw new Error('A Drive file ID is required.');
  const sheet = getDataSheet_('File_Metadata');
  const headers = getHeaderMap_(sheet);
  let row = findMetadataRowByFileId_(sheet, headers, fileId);
  let recordModule;
  let purpose;
  let mediaType;
  if (row) {
    recordModule = String(row[headers.Record_Module - 1]);
    purpose = String(row[headers.Purpose - 1] || '');
    mediaType = String(row[headers.Media_Type - 1] || '').toUpperCase();
  } else {
    const productImageSheet = getDataSheet_('Product_Images');
    const productImageHeaders = getHeaderMap_(productImageSheet);
    row = findMetadataRowByFileId_(productImageSheet, productImageHeaders, fileId);
    if (!row) throw new Error('The requested file is not registered in the ERP database.');
    recordModule = 'Products';
    purpose = String(productImageHeaders.Purpose ? row[productImageHeaders.Purpose - 1] || '' : '');
    mediaType = 'IMAGE';
  }
  if (recordModule === 'Products') requireProductImagePreviewAccess_(purpose);
  else requireModuleAccess_(recordModule, 'read');
  if (mediaType !== 'IMAGE') {
    throw new Error('Only registered ERP images can be previewed here.');
  }
  const file = DriveApp.getFileById(String(fileId));
  if (file.isTrashed()) throw new Error('The requested ERP file has been moved to Drive trash.');
  const mimeType = String(file.getMimeType() || '').toLowerCase();
  if (mimeType.indexOf('image/') !== 0) throw new Error('The registered ERP image has an unsupported file type.');
  const bytes = file.getBlob().getBytes();
  if (!bytes.length) throw new Error('The registered ERP image is empty.');
  if (bytes.length > 2.5 * 1024 * 1024) {
    throw new Error('The image is too large to preview. Edit the category and upload it again.');
  }
  return {
    fileId: file.getId(),
    mimeType: mimeType,
    base64Data: Utilities.base64Encode(bytes),
  };
}

function getAuthorizedLabelPdf(fileId) {
  if (!fileId) throw new Error('A registered platform label file ID is required.');
  const sheet = getDataSheet_('File_Metadata');
  const headers = getHeaderMap_(sheet);
  const row = findMetadataRowByFileId_(sheet, headers, fileId);
  if (!row) throw new Error('The requested file is not registered in the ERP database.');
  if (String(row[headers.Record_Module - 1]) !== 'Product_Listings'
    || String(row[headers.Purpose - 1] || '').trim().toLowerCase() !== 'platform-label') {
    throw new Error('Only registered platform label PDFs can be downloaded here.');
  }
  requireProductLabelReadAccess_();
  const file = DriveApp.getFileById(String(fileId));
  if (file.isTrashed()) throw new Error('The requested platform label PDF has been moved to Drive trash.');
  if (String(file.getMimeType()).toLowerCase() !== 'application/pdf') {
    throw new Error('The registered platform label is not a PDF.');
  }
  const bytes = file.getBlob().getBytes();
  if (!bytes.length || bytes.length > 2.5 * 1024 * 1024) {
    throw new Error('The registered platform label PDF exceeds the 2.5 MB download limit.');
  }
  if (String.fromCharCode.apply(null, bytes.slice(0, 5)) !== '%PDF-') {
    throw new Error('The registered platform label file is not a valid PDF.');
  }
  return {
    fileName: sanitizeFileName_(file.getName()),
    mimeType: 'application/pdf',
    base64Data: Utilities.base64Encode(bytes),
  };
}

function setupFolderPermissions() {
  const adminEmail = requireAdmin_();
  setupDriveSubfolders();
  setupDatabaseSheets();
  const root = getOrCreateRootFolder_();
  const properties = PropertiesService.getScriptProperties();
  const admins = getEmailList_(properties.getProperty('ADMIN_EMAILS'));
  const spreadsheet = getSpreadsheet_();
  const roleEmails = getRoleEmailsByName_(spreadsheet);
  roleEmails.ADMIN = (roleEmails.ADMIN || []).concat(roleEmails.ADMINISTRATOR || []);
  admins.concat(roleEmails.ADMIN || []).forEach(function (email) {
    if (admins.indexOf(email) === -1) admins.push(email);
  });
  if (admins.indexOf(adminEmail) === -1) admins.push(adminEmail);

  enforcePrivateSharing_(root);
  admins.forEach(function (email) { root.addEditor(email); });
  STORAGE_CONFIG.folders.forEach(function (name) {
    const folder = getChildFolder_(root, name);
    admins.forEach(function (email) { folder.addEditor(email); });
  });

  enforcePrivateSharing_(DriveApp.getFileById(spreadsheet.getId()));
  admins.forEach(function (email) { spreadsheet.addEditor(email); });

  const rawFolderAccess = properties.getProperty('FOLDER_ACCESS_JSON');
  if (rawFolderAccess) {
    let folderAccess;
    try {
      folderAccess = JSON.parse(rawFolderAccess);
    } catch (error) {
      throw new Error('FOLDER_ACCESS_JSON is invalid JSON: ' + error.message);
    }
    Object.keys(folderAccess).forEach(function (folderName) {
      if (STORAGE_CONFIG.folders.indexOf(folderName) === -1) {
        throw new Error('FOLDER_ACCESS_JSON contains an unknown folder: ' + folderName);
      }
      const grants = folderAccess[folderName] || {};
      const folder = getChildFolder_(root, folderName);
      Object.keys(grants).forEach(function (roleName) {
        const role = String(roleName).toUpperCase().replace(/[\s-]+/g, '_');
        const listedEmails = grants[roleName];
        if (listedEmails === undefined) return;
        if (!Array.isArray(listedEmails)) throw new Error(folderName + ' ' + role + ' access must be an email array.');
        listedEmails.forEach(function (emailValue) {
          const email = String(emailValue).trim().toLowerCase();
          const authorizedEmails = roleEmails[role] || [];
          if (authorizedEmails.indexOf(email) === -1) {
            throw new Error(email + ' is not assigned to the active ' + role + ' role.');
          }
          if (admins.indexOf(email) === -1) folder.addViewer(email);
        });
      });
    });
  }
  return { rootFolderId: root.getId(), spreadsheetId: spreadsheet.getId(), configuredBy: adminEmail };
}

function getRoleEmailsByName_(spreadsheet) {
  const result = {};
  const users = spreadsheet.getSheetByName('Users');
  const roles = spreadsheet.getSheetByName('Roles');
  if (users && roles && users.getLastRow() > 1 && roles.getLastRow() > 1) {
    const userHeaders = getHeaderMap_(users);
    const roleHeaders = getHeaderMap_(roles);
    const userRows = users.getRange(2, 1, users.getLastRow() - 1, users.getLastColumn()).getValues();
    const roleRows = roles.getRange(2, 1, roles.getLastRow() - 1, roles.getLastColumn()).getValues();
    const roleNames = {};
    roleRows.forEach(function (row) {
      if (String(row[roleHeaders.Status - 1] || '').toUpperCase() !== 'ACTIVE') return;
      const roleId = String(row[roleHeaders.ID - 1] || '');
      const roleName = String(row[roleHeaders.Role_Name - 1] || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
      if (roleId && roleName) roleNames[roleId] = roleName;
    });
    userRows.forEach(function (row) {
      if (String(row[userHeaders.Status - 1] || '').toUpperCase() !== 'ACTIVE') return;
      const email = String(row[userHeaders.Email - 1] || '').trim().toLowerCase();
      const roleName = roleNames[String(row[userHeaders.Role_ID - 1] || '')];
      if (!email || !roleName) return;
      if (!result[roleName]) result[roleName] = [];
      if (result[roleName].indexOf(email) === -1) result[roleName].push(email);
    });
  }
  result.SUPERVISOR = (result.SUPERVISOR || []).concat(getEmailList_(PropertiesService.getScriptProperties().getProperty('SUPERVISOR_EMAILS')));
  result.EMPLOYEE = (result.EMPLOYEE || []).concat(getEmailList_(PropertiesService.getScriptProperties().getProperty('EMPLOYEE_EMAILS')));
  return result;
}

function enforcePrivateSharing_(driveItem) {
  driveItem.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.VIEW);
  if (typeof driveItem.getFolders === 'function') {
    const files = driveItem.getFiles();
    while (files.hasNext()) enforcePrivateSharing_(files.next());
    const folders = driveItem.getFolders();
    while (folders.hasNext()) enforcePrivateSharing_(folders.next());
  }
}
