function doGet() {
  return jsonOutput_({
    service: 'Mahalaxmi Enterprise ERP API',
    status: 'READY',
    message: 'Use the authorized Vercel frontend.',
  });
}

function doPost(event) {
  const properties = PropertiesService.getScriptProperties();
  const expectedToken = properties.getProperty('ERP_PROXY_TOKEN');
  if (!expectedToken) return jsonOutput_({ ok: false, code: 'AUTH_NOT_CONFIGURED', error: 'ERP_PROXY_TOKEN is not configured.' });

  let request;
  try {
    request = JSON.parse(event && event.postData && event.postData.contents || '{}');
  } catch (error) {
    return jsonOutput_({ ok: false, error: 'Request body must be valid JSON.' });
  }
  const proxyTokenValid = Boolean(request.proxyToken) && (typeof constantTimeEqual_ === 'function'
    ? constantTimeEqual_(String(request.proxyToken), String(expectedToken))
    : request.proxyToken === expectedToken);
  if (!proxyTokenValid) {
    return jsonOutput_({ ok: false, code: 'PROXY_UNAUTHORIZED', error: 'The ERP proxy is not authorized.' });
  }

  if (typeof resetRequestMemo_ === 'function') resetRequestMemo_();

  const action = String(request.action || '');
  const authHandlers = {
    getAuthSetupStatus: function () { return getAuthSetupStatus_(); },
    authenticateErpUser: function () { return authenticateErpUser_(request.email, request.password); },
    refreshErpSession: function () { return refreshErpSession_(request.refreshToken); },
    revokeErpSession: function () { return revokeErpSession_(request.refreshToken); },
    getPublicAssessment: function () { return getPublicAssessment_(request.token); },
    mcpServiceList: function () {
      const a = Array.isArray(request.args) ? request.args : [];
      const sheetName = String(a[0] || 'Leads');
      const opts = a[1] || {};
      const pageSize = Math.min(Number(opts.pageSize) || 50, 200);
      const ss = getSpreadsheet_();
      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) return { ok: false, error: 'Sheet not found: ' + sheetName };
      const values = sheet.getDataRange().getValues();
      if (values.length < 2) return { ok: true, rows: [], total: 0 };
      const headers = values[0].map(function (h) { return String(h || '').trim(); });
      const rows = [];
      const start = Math.max(1, values.length - pageSize);
      for (let i = values.length - 1; i >= start; i -= 1) {
        const obj = {};
        for (let c = 0; c < headers.length; c += 1) {
          if (headers[c]) obj[headers[c]] = values[i][c];
        }
        rows.push(obj);
      }
      return { ok: true, rows: rows, total: values.length - 1 };
    },
    mcpServiceSave: function () {
      const a = Array.isArray(request.args) ? request.args : [];
      const payload = a[0] || {};
      const sheetName = String(payload.sheetName || 'Leads');
      const data = payload.data || {};
      const ss = getSpreadsheet_();
      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) return { ok: false, error: 'Sheet not found: ' + sheetName };
      const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const targetId = String(data.ID || data.id || '').trim();
      const idColIdx = headers.findIndex(function (h) { return String(h || '').trim().toLowerCase() === 'id'; });
      if (targetId && idColIdx !== -1) {
        const allValues = sheet.getDataRange().getValues();
        for (let r = 1; r < allValues.length; r += 1) {
          if (String(allValues[r][idColIdx] || '').trim() === targetId) {
            headers.forEach(function (h, cIdx) {
              const key = String(h || '').trim();
              if (!key) return;
              const lower = key.toLowerCase();
              const found = Object.keys(data).find(function (k) { return k.toLowerCase() === lower; });
              if (found !== undefined && data[found] !== undefined) {
                sheet.getRange(r + 1, cIdx + 1).setValue(data[found]);
              }
            });
            return { ok: true, action: 'updated', id: targetId, sheetName: sheetName };
          }
        }
      }
      const row = headers.map(function (h) {
        const key = String(h || '').trim();
        if (!key) return '';
        if (data[key] !== undefined) return data[key];
        const lower = key.toLowerCase();
        const found = Object.keys(data).find(function (k) { return k.toLowerCase() === lower; });
        return found ? data[found] : '';
      });
      sheet.appendRow(row);
      const fromMantis = String(data.source || data.Sync_Source || '').toLowerCase() === 'mantisai';
      if (sheetName === 'Leads' && !fromMantis) {
        if (!obj.category) obj.category = obj.business_type || obj.notes || 'B2B Lead';
    try {
          const mantisKey = PropertiesService.getScriptProperties().getProperty('MANTIS_API_KEY') || '';
          const headersObj = mantisKey ? { 'Authorization': 'Bearer ' + mantisKey, 'x-api-key': mantisKey } : {};
          const mantisPayload = Object.assign({}, data, {
            category: data.category || data.business_type || data.notes || 'B2B Lead',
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
      return { ok: true, action: 'created', sheetName: sheetName };
    },
    submitPublicAssessment: function () { return submitPublicAssessment_(request.token, request.answers, request.tabSwitches); },
    getPublicMeeting: function () { return getPublicMeeting_(request.token); },
  };
  if (authHandlers[action]) {
    try {
      return jsonOutput_({ ok: true, data: authHandlers[action]() });
    } catch (error) {
      return jsonOutput_({
        ok: false,
        code: error && error.code ? error.code : 'AUTH_REQUEST_FAILED',
        error: error && error.message ? error.message : String(error),
      });
    }
  }

  let identity;
  try {
    identity = verifyErpAccessToken_(request.accessToken);
  } catch (error) {
    return jsonOutput_({
      ok: false,
      code: error && error.code ? error.code : 'UNAUTHENTICATED',
      error: error && error.message ? error.message : String(error),
    });
  }

  const handlers = {
    getErpBootstrap: function () { return getErpBootstrap(); },
    getDashboardSnapshot: function () { return getDashboardSnapshot(); },
    getBusinessAlerts: function () { return getBusinessAlerts(); },
    getCuttingReport: function (args) { return getCuttingReport(args[0], args[1]); },
    getWorkerEarningsReport: function (args) { return getWorkerEarningsReport(args[0], args[1]); },
    getGstSummary: function (args) { return getGstSummary(args[0]); },
    lookupBundleByCode: function (args) { return lookupBundleByCode(args[0]); },
    getMonthlyAccountingRecords: function (args) { return getMonthlyAccountingRecords(args[0], args[1], args[2]); },
    getMonthlyProfitAndLoss: function (args) { return getMonthlyProfitAndLoss(args[0]); },
    getSalesOrderItemOptions: function () { return getSalesOrderItemOptions(); },
    getProductionProductOptions: function () { return getProductionProductOptions(); },
    getModuleReferenceOptions: function (args) { return getModuleReferenceOptions(args[0]); },
    getSystemStatus: function () { return getSystemStatus(); },
    listRecords: function (args) { return listRecords(args[0], args[1]); },
    searchRecords: function (args) { return searchRecords(args[0], args[1], args[2]); },
    getRecord: function (args) { return getRecord(args[0], args[1]); },
    saveRecord: function (args) { return saveRecord(args[0]); },
    convertLeadToCustomer: function (args) { return convertLeadToCustomer(args[0]); },
    deleteRecord: function (args) { return deleteRecord(args[0]); },
    createErpUser: function (args) { return createErpUser(args[0], args[1], args[2], args[3]); },
    uploadFile: function (args) { return uploadFile(args[0]); },
    searchFiles: function (args) { return searchFiles(args[0]); },
    getAuthorizedFilePreview: function (args) { return getAuthorizedFilePreview(args[0]); },
    getProductLabelDownloads: function (args) { return getProductLabelDownloads(args[0]); },
    getAuthorizedLabelPdf: function (args) { return getAuthorizedLabelPdf(args[0]); },
    getInventoryItemOptions: function (args) { return getInventoryItemOptions(args[0]); },
    postInventoryMovement: function (args) { return postInventoryMovement(args[0]); },
    releaseQcStock: function (args) { return releaseQcStock(args[0], args[1], args[2]); },
    sendErpEmail: function (args) { return sendErpEmail(args[0]); },
    sendDailySummaryEmail: function () { return sendDailySummaryEmail(); },
    scheduleErpMeeting: function (args) { return scheduleErpMeeting(args[0]); },
    cancelErpMeeting: function (args) { return cancelErpMeeting(args[0]); },
    deleteErpMeetingRecord: function (args) { return deleteErpMeetingRecord(args[0]); },
    listUpcomingErpMeetings: function (args) { return listUpcomingErpMeetings(args[0]); },
    getMeetingContactOptions: function () { return getMeetingContactOptions(); },
    createInterviewAssessment: function (args) { return createInterviewAssessment(args[0]); },
    listInterviewAssessments: function () { return listInterviewAssessments(); },
  };
  const handler = handlers[action];
  if (!handler) return jsonOutput_({ ok: false, error: 'Unsupported ERP API action.' });

  ERP_PROXY_IDENTITY = identity.email;
  try {
    const result = handler(Array.isArray(request.args) ? request.args : []);
    return jsonOutput_({ ok: true, data: result });
  } catch (error) {
    return jsonOutput_({ ok: false, error: error && error.message ? error.message : String(error) });
  } finally {
    ERP_PROXY_IDENTITY = '';
    if (typeof resetRequestMemo_ === 'function') resetRequestMemo_();
  }
}

function jsonOutput_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function syncExistingLeadsToMantis() {
  const mantisKey = PropertiesService.getScriptProperties().getProperty('MANTIS_API_KEY') || '';
  if (!mantisKey) throw new Error('MANTIS_API_KEY is not set in Script Properties.');
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName('Leads');
  if (!sheet) return { ok: false, error: 'Leads sheet not found' };
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return { ok: true, sent: 0 };
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  let sent = 0;
  for (let i = 1; i < values.length; i += 1) {
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      if (headers[c]) obj[headers[c]] = values[i][c];
    }
    if (!obj.category) obj.category = obj.business_type || obj.notes || 'B2B Lead';
    try {
      const resp = UrlFetchApp.fetch('https://app.mantisai.in/api/public/crm/ingest', {
        method: 'post',
        contentType: 'application/json',
        headers: { 'Authorization': 'Bearer ' + mantisKey, 'x-api-key': mantisKey },
        payload: JSON.stringify(obj),
        muteHttpExceptions: true,
      });
      if (i === 1) {
        Logger.log('MantisAI status=' + resp.getResponseCode() + ' body=' + resp.getContentText());
      }
      sent += 1;
    } catch (e) { Logger.log('MantisAI err=' + e); }
  }
  return { ok: true, sent: sent };
}
