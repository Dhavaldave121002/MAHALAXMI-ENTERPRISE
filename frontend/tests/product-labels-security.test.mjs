import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const storageSource = await readFile(new URL('../../DriveStorage.gs', import.meta.url), 'utf8');
const operationsSource = await readFile(new URL('../../Operations.gs', import.meta.url), 'utf8');

function storageContext({ purpose = 'platform-label', authorize = () => {}, bytes = [37, 80, 68, 70, 45, 1], mediaType = 'DOCUMENT' } = {}) {
  const metadata = ['Product_Listings', purpose, 'label-file-1'];
  const context = {
    STORAGE_CONFIG: { maxUploadBytes: 25 * 1024 * 1024 },
    normalizeModuleName_: (name) => name,
    MIME_TYPES: { 'application/pdf': true },
    requireModuleAccess_: () => ({ email: 'supervisor@example.com' }),
    requireRecordExists_: () => {},
    requireProductLabelReadAccess_: authorize,
    getMediaType_: () => mediaType,
    sanitizeFileName_: (name) => name,
    getDataSheet_: () => ({
      getLastRow: () => 2,
      getLastColumn: () => metadata.length,
      getRange: () => ({ getValues: () => [metadata] }),
    }),
    getHeaderMap_: () => ({ Record_Module: 1, Purpose: 2, File_ID: 3 }),
    DriveApp: {
      getFileById: () => ({
        isTrashed: () => false,
        getMimeType: () => 'application/pdf',
        getName: () => 'official-label.pdf',
        getBlob: () => ({ getBytes: () => bytes }),
      }),
    },
    Utilities: {
      base64Decode: () => bytes,
      base64Encode: (input) => Buffer.from(input).toString('base64'),
    },
  };
  vm.createContext(context);
  vm.runInContext(storageSource, context, { filename: 'DriveStorage.gs' });
  return context;
}

test('category image uploads use the shared attachment folder and image-only route', () => {
  const context = storageContext({ mediaType: 'IMAGE' });
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.resolveUploadRoute_('Product_Categories', 'IMAGE', 'category'))),
    { folderName: '17_OTHER_ATTACHMENTS', mediaSubfolder: 'Category_Images' },
  );
});

test('stored image previews use a direct Drive thumbnail URL', () => {
  const context = storageContext({ mediaType: 'IMAGE' });
  assert.equal(
    context.getDriveImagePreviewUrl_('drive file/id'),
    'https://drive.google.com/thumbnail?id=drive%20file%2Fid&sz=w480',
  );
});

test('authorized image previews return private Drive bytes only to permitted readers', () => {
  const metadata = ['private-image', 'Product_Categories', 'IMAGE', 'https://drive.google.com/thumbnail'];
  let permissionChecks = 0;
  let driveReads = 0;
  const context = {
    getDataSheet_: () => ({
      getLastRow: () => 2,
      getLastColumn: () => metadata.length,
      getRange: () => ({ getValues: () => [metadata] }),
    }),
    getHeaderMap_: () => ({ File_ID: 1, Record_Module: 2, Media_Type: 3, Preview_URL: 4 }),
    requireModuleAccess_: (moduleName, operation) => {
      permissionChecks += 1;
      assert.equal(moduleName, 'Product_Categories');
      assert.equal(operation, 'read');
    },
    DriveApp: {
      getFileById: (fileId) => {
        driveReads += 1;
        assert.equal(fileId, 'private-image');
        return {
          getId: () => fileId,
          isTrashed: () => false,
          getMimeType: () => 'image/png',
          getBlob: () => ({ getBytes: () => [137, 80, 78, 71] }),
        };
      },
    },
    Utilities: { base64Encode: (bytes) => Buffer.from(bytes).toString('base64') },
  };
  vm.createContext(context);
  vm.runInContext(storageSource, context, { filename: 'DriveStorage.gs' });

  assert.deepEqual(
    JSON.parse(JSON.stringify(context.getAuthorizedFilePreview('private-image'))),
    { fileId: 'private-image', mimeType: 'image/png', base64Data: 'iVBORw==' },
  );
  assert.equal(permissionChecks, 1);
  assert.equal(driveReads, 1);
});

test('product previews use picker permissions when the user has no Products module access', () => {
  const metadata = ['private-product-image', 'Products', 'IMAGE', 'product'];
  let authorizedPurpose = '';
  const context = {
    getDataSheet_: () => ({
      getLastRow: () => 2,
      getLastColumn: () => metadata.length,
      getRange: () => ({ getValues: () => [metadata] }),
    }),
    getHeaderMap_: () => ({ File_ID: 1, Record_Module: 2, Media_Type: 3, Purpose: 4 }),
    requireProductImagePreviewAccess_: (purpose) => { authorizedPurpose = purpose; },
    requireModuleAccess_: () => assert.fail('product preview must use picker-aware authorization'),
    DriveApp: {
      getFileById: () => ({
        getId: () => 'private-product-image',
        isTrashed: () => false,
        getMimeType: () => 'image/jpeg',
        getBlob: () => ({ getBytes: () => [255, 216, 255] }),
      }),
    },
    Utilities: { base64Encode: (bytes) => Buffer.from(bytes).toString('base64') },
  };
  vm.createContext(context);
  vm.runInContext(storageSource, context, { filename: 'DriveStorage.gs' });
  const preview = JSON.parse(JSON.stringify(context.getAuthorizedFilePreview('private-product-image')));
  assert.equal(authorizedPurpose, 'product');
  assert.equal(preview.mimeType, 'image/jpeg');
  assert.equal(preview.base64Data, '/9j/');
});

test('legacy product images without file metadata remain previewable through product-image authorization', () => {
  const sheets = {
    File_Metadata: { headers: { File_ID: 1, Record_Module: 2, Media_Type: 3, Purpose: 4 }, values: [] },
    Product_Images: { headers: { File_ID: 1, Purpose: 2 }, values: [['legacy-product-image', 'product']] },
  };
  let authorizedPurpose = '';
  const context = {
    getDataSheet_: (name) => {
      const sheet = sheets[name];
      return {
        name,
        values: sheet.values,
        getLastRow: () => sheet.values.length + 1,
        getLastColumn: () => Object.keys(sheet.headers).length,
        getRange: () => ({ getValues: () => sheet.values }),
      };
    },
    getHeaderMap_: (sheet) => sheets[sheet.name].headers,
    requireProductImagePreviewAccess_: (purpose) => { authorizedPurpose = purpose; },
    requireModuleAccess_: () => assert.fail('legacy product preview must use picker-aware authorization'),
    DriveApp: {
      getFileById: () => ({
        getId: () => 'legacy-product-image',
        isTrashed: () => false,
        getMimeType: () => 'image/png',
        getBlob: () => ({ getBytes: () => [137, 80, 78, 71] }),
      }),
    },
    Utilities: { base64Encode: (bytes) => Buffer.from(bytes).toString('base64') },
  };
  vm.createContext(context);
  vm.runInContext(storageSource, context, { filename: 'DriveStorage.gs' });

  const preview = JSON.parse(JSON.stringify(context.getAuthorizedFilePreview('legacy-product-image')));
  assert.equal(authorizedPurpose, 'product');
  assert.equal(preview.mimeType, 'image/png');
  assert.equal(preview.base64Data, 'iVBORw==');
});

test('authorized image previews reject non-images and stop before Drive access when permission fails', () => {
  const metadata = ['private-document', 'Product_Categories', 'DOCUMENT', ''];
  let driveReads = 0;
  const context = {
    getDataSheet_: () => ({
      getLastRow: () => 2,
      getLastColumn: () => metadata.length,
      getRange: () => ({ getValues: () => [metadata] }),
    }),
    getHeaderMap_: () => ({ File_ID: 1, Record_Module: 2, Media_Type: 3, Preview_URL: 4 }),
    requireModuleAccess_: () => { throw new Error('Access denied.'); },
    DriveApp: { getFileById: () => { driveReads += 1; } },
  };
  vm.createContext(context);
  vm.runInContext(storageSource, context, { filename: 'DriveStorage.gs' });
  assert.throws(() => context.getAuthorizedFilePreview('private-document'), /Access denied/);
  assert.equal(driveReads, 0);

  context.requireModuleAccess_ = () => {};
  assert.throws(() => context.getAuthorizedFilePreview('private-document'), /Only registered ERP images/);
  assert.equal(driveReads, 0);
});

test('category image purpose rejects non-image files on the server', () => {
  const context = storageContext({ mediaType: 'DOCUMENT' });
  assert.throws(() => context.uploadFile({
    recordModule: 'Product_Categories',
    recordId: 'category-1',
    base64Data: 'AQID',
    mimeType: 'application/pdf',
    fileName: 'category.pdf',
    purpose: 'category',
  }), /must be image files/);
});

test('official label upload rejects non-PDF content on the server', () => {
  const context = storageContext();
  assert.throws(() => context.uploadFile({
    recordModule: 'Product_Listings',
    recordId: 'listing-1',
    base64Data: 'AQID',
    mimeType: 'image/png',
    fileName: 'label.png',
    purpose: 'platform-label',
  }), /must be uploaded as PDF/);
});

test('official label upload rejects PDF MIME types without a PDF signature', () => {
  const context = storageContext({ bytes: [110, 111, 116, 112, 100] });
  assert.throws(() => context.uploadFile({
    recordModule: 'Product_Listings',
    recordId: 'listing-1',
    base64Data: 'bm90cGQ=',
    mimeType: 'application/pdf',
    fileName: 'label.pdf',
    purpose: 'platform-label',
  }), /not a valid PDF/);
});

test('label download rejects unrelated Product_Listings attachments before authorization', () => {
  let authorizationCalled = false;
  const context = storageContext({
    purpose: 'invoice',
    authorize: () => { authorizationCalled = true; },
  });
  assert.throws(() => context.getAuthorizedLabelPdf('label-file-1'), /Only registered platform label PDFs/);
  assert.equal(authorizationCalled, false);
});

test('label download returns bytes only after label-specific access is checked', () => {
  let authorizationCalled = false;
  const context = storageContext({
    authorize: () => { authorizationCalled = true; },
  });
  const result = context.getAuthorizedLabelPdf('label-file-1');
  assert.equal(authorizationCalled, true);
  assert.equal(result.mimeType, 'application/pdf');
  assert.equal(result.fileName, 'official-label.pdf');
  assert.equal(result.base64Data, Buffer.from([37, 80, 68, 70, 45, 1]).toString('base64'));
});

test('label listing joins SKU and official PDF metadata but returns only label-safe fields', () => {
  const rowsBySheet = {
    Products: {
      headers: ['ID', 'SKU', 'Product_Name', 'Cost_Price'],
      rows: [
        ['product-1', 'SKU-100', 'Cotton Shirt', 25],
        ['product-2', 'SKU-200', 'Linen Scarf', 15],
      ],
    },
    Product_Listings: {
      headers: ['ID', 'Product_ID', 'Platform', 'Platform_SKU'],
      rows: [
        ['listing-1', 'product-1', 'Amazon', 'AMZ-100'],
        ['listing-2', 'product-2', 'Flipkart', 'FLP-200'],
      ],
    },
    File_Metadata: {
      headers: ['ID', 'Record_Module', 'Record_ID', 'Purpose', 'MIME_Type', 'File_ID', 'File_Name'],
      rows: [['file-1', 'Product_Listings', 'listing-1', 'platform-label', 'application/pdf', 'drive-file-1', 'amazon-label.pdf']],
    },
  };
  let authorized = false;
  const context = {
    requireProductLabelReadAccess_: () => { authorized = true; },
    getDataSheet_: (name) => {
      const source = rowsBySheet[name];
      return {
        headers: source.headers,
        getLastRow: () => source.rows.length + 1,
        getLastColumn: () => source.headers.length,
        getRange: () => ({ getValues: () => source.rows }),
      };
    },
    getHeaderMap_: (sheet) => Object.fromEntries(sheet.headers.map((name, index) => [name, index + 1])),
    rowToRecord_: (row, headers) => Object.fromEntries(
      Object.entries(headers).map(([name, index]) => [name, row[index - 1]]),
    ),
  };
  vm.createContext(context);
  vm.runInContext(operationsSource, context, { filename: 'Operations.gs' });
  const result = context.getProductLabelDownloads({ query: 'sku-100', platform: 'amazon', limit: 25 });

  assert.equal(authorized, true);
  assert.deepEqual(Array.from(result.platforms), ['Amazon', 'Flipkart']);
  assert.equal(result.total, 1);
  assert.deepEqual({ ...result.records[0] }, {
    listingId: 'listing-1',
    sku: 'SKU-100',
    productName: 'Cotton Shirt',
    platform: 'Amazon',
    platformSku: 'AMZ-100',
    officialPdfFileId: 'drive-file-1',
    officialPdfFileName: 'amazon-label.pdf',
  });
  assert.equal(Object.hasOwn(result.records[0], 'Cost_Price'), false);
});
