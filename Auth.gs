const AUTH_USER_HEADERS_ = [
  'Email',
  'Password_Salt',
  'Password_Hash',
  'Failed_Attempts',
  'Locked_Until',
  'Created_At',
  'Updated_At',
];

const AUTH_SESSION_HEADERS_ = [
  'Session_ID',
  'Email',
  'Refresh_Token_Hash',
  'Created_At',
  'Expires_At',
  'Status',
];

const ACCESS_TOKEN_TTL_SECONDS_ = 15 * 60;
const REFRESH_TOKEN_TTL_DAYS_ = 30;
const MAX_LOGIN_ATTEMPTS_ = 5;
const LOGIN_LOCK_MINUTES_ = 15;

function setupPrivateAuthSheets_() {
  const spreadsheet = getSpreadsheet_();
  const definitions = [
    { name: 'Auth_Users', headers: AUTH_USER_HEADERS_ },
    { name: 'Auth_Sessions', headers: AUTH_SESSION_HEADERS_ },
  ];
  definitions.forEach(function (definition) {
    const sheet = spreadsheet.getSheetByName(definition.name) || spreadsheet.insertSheet(definition.name);
    ensureHeaders_(sheet, definition.headers);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  });
}

function getAuthSetupStatus_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('MASTER_SPREADSHEET_ID');
  const configured = Boolean(
    spreadsheetId
    && isValidAuthSecret_(properties.getProperty('ERP_SESSION_SECRET'))
    && isValidAuthSecret_(properties.getProperty('ERP_PASSWORD_PEPPER'))
  );
  if (!configured) return { configured: false };
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    return {
      configured: ['Users', 'Roles', 'Auth_Users', 'Auth_Sessions'].every(function (name) {
        return Boolean(spreadsheet.getSheetByName(name));
      }),
    };
  } catch (error) {
    return { configured: false };
  }
}

function createErpUser(email, roleId, employeeRecordId, password) {
  const adminEmail = requireAdmin_();
  email = normalizeAuthEmail_(email);
  validateNewPassword_(password);
  if (!email || !roleId) throw new Error('Provide a valid email address and active role ID.');
  getAuthSecrets_();
  getPrivateAuthSheet_('Auth_Users');
  getPrivateAuthSheet_('Auth_Sessions');
  const role = getRoleById_(roleId);
  if (employeeRecordId) requireRecordExists_('Employees', employeeRecordId);

  const userSheet = getDataSheet_('Users');
  if (findSheetRowByValue_(userSheet, 'Email', email, true)) {
    throw new Error('A user with this email already exists.');
  }
  const user = {
    ID: Utilities.getUuid(),
    Created_At: new Date(),
    Updated_At: new Date(),
    Employee_ID: getEmployeeId_(adminEmail),
    Email: email,
    Employee_Record_ID: employeeRecordId || '',
    Role_ID: String(roleId),
    Status: 'ACTIVE',
  };
  const headers = getHeaderMap_(userSheet);
  userSheet.appendRow(Object.keys(headers).map(function (header) {
    return user[header] === undefined ? '' : user[header];
  }));
  setErpPassword_(email, password, adminEmail);
  appendAuditLog_(adminEmail, 'USER_CREATED', 'Users', user.ID, null, user);
  bumpDataRevision_('Users');
  let tasksCreated = 0;
  if (typeof generateMonthlyTasksForUser_ === 'function') {
    try {
      const roleHeaders = getHeaderMap_(getDataSheet_('Roles'));
      const roleName = role && roleHeaders && roleHeaders.Role_Name ? role[roleHeaders.Role_Name - 1] : '';
      tasksCreated = generateMonthlyTasksForUser_(email, roleName, employeeRecordId, adminEmail);
    } catch (_ignoredTasks) { /* user creation succeeds even if Tasks sheet is unavailable */ }
  }
  return { id: user.ID, email: email, roleId: String(roleId), tasksCreated: tasksCreated };
}

function setErpUserPassword(email, password) {
  const adminEmail = requireAdmin_();
  email = normalizeAuthEmail_(email);
  validateNewPassword_(password);
  if (!email) throw new Error('Provide a valid email address.');
  if (getEmailList_(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS')).indexOf(email) === -1) {
    getRoleProfile_(email);
  }
  setErpPassword_(email, password, adminEmail);
  appendAuditLog_(adminEmail, 'PASSWORD_RESET', 'Auth_Users', email, null, { Email: email });
  return { email: email, updated: true };
}

function setErpPassword_(email, password, adminEmail) {
  const secrets = getAuthSecrets_();
  const sheet = getPrivateAuthSheet_('Auth_Users');
  const columns = getHeaderMap_(sheet);
  const match = findSheetRowByValue_(sheet, 'Email', email, true);
  const salt = createRandomToken_();
  const hash = derivePasswordHash_(password, salt, secrets.passwordPepper);
  const now = new Date();
  if (match) {
    sheet.getRange(match, columns.Password_Salt).setValue(salt);
    sheet.getRange(match, columns.Password_Hash).setValue(hash);
    sheet.getRange(match, columns.Failed_Attempts).setValue(0);
    sheet.getRange(match, columns.Locked_Until).setValue('');
    sheet.getRange(match, columns.Updated_At).setValue(now);
  } else {
    sheet.appendRow([
      email,
      salt,
      hash,
      0,
      '',
      now,
      now,
    ]);
  }
  revokeAllErpSessions_(email);
}

function authenticateErpUser_(email, password) {
  email = normalizeAuthEmail_(email);
  if (!email || typeof password !== 'string' || password.length < 1 || password.length > 256) {
    throw authError_('Email or password is incorrect, or this ERP account is inactive.', 'INVALID_CREDENTIALS');
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const secrets = getAuthSecrets_();
    const sheet = getPrivateAuthSheet_('Auth_Users');
    const columns = getHeaderMap_(sheet);
    const row = findSheetRowByValue_(sheet, 'Email', email, true);
    const salt = row ? String(sheet.getRange(row, columns.Password_Salt).getValue() || '') : 'unknown-account-salt';
    const storedHash = row ? String(sheet.getRange(row, columns.Password_Hash).getValue() || '') : '';
    const passwordHash = derivePasswordHash_(password, salt, secrets.passwordPepper);
    const now = new Date();
    const lockedUntil = row ? sheet.getRange(row, columns.Locked_Until).getValue() : '';
    const locked = lockedUntil instanceof Date && lockedUntil.getTime() > now.getTime();
    const valid = row && storedHash && constantTimeEqual_(passwordHash, storedHash);

    if (!valid || locked) {
      if (row && !locked) {
        const failures = Number(sheet.getRange(row, columns.Failed_Attempts).getValue() || 0) + 1;
        sheet.getRange(row, columns.Failed_Attempts).setValue(failures);
        if (failures >= MAX_LOGIN_ATTEMPTS_) {
          sheet.getRange(row, columns.Locked_Until).setValue(
            new Date(now.getTime() + LOGIN_LOCK_MINUTES_ * 60 * 1000)
          );
        }
      }
      throw authError_('Email or password is incorrect, or this ERP account is inactive.', 'INVALID_CREDENTIALS');
    }

    try {
      getRoleProfile_(email);
    } catch (error) {
      throw authError_('Email or password is incorrect, or this ERP account is inactive.', 'INVALID_CREDENTIALS');
    }

    sheet.getRange(row, columns.Failed_Attempts).setValue(0);
    sheet.getRange(row, columns.Locked_Until).setValue('');
    sheet.getRange(row, columns.Updated_At).setValue(now);
    cleanupOldErpSessions_();
    return createErpSession_(email);
  } finally {
    lock.releaseLock();
  }
}

function getAuthSessionCache_() {
  return (typeof CacheService !== 'undefined' && typeof CacheService.getScriptCache === 'function')
    ? CacheService.getScriptCache()
    : null;
}

function invalidateSessionCache_(sessionId) {
  const cache = getAuthSessionCache_();
  if (cache && sessionId) cache.remove('erp-sid:' + String(sessionId));
}

function refreshErpSession_(refreshToken) {
  if (typeof refreshToken !== 'string' || refreshToken.length < 32 || refreshToken.length > 256) {
    return { authenticated: false };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getPrivateAuthSheet_('Auth_Sessions');
    const columns = getHeaderMap_(sheet);
    const row = findSheetRowByValue_(sheet, 'Refresh_Token_Hash', hashRefreshToken_(refreshToken), true);
    if (!row) return { authenticated: false };
    const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
    const status = String(values[columns.Status - 1] || '').toUpperCase();
    const expiresAt = values[columns.Expires_At - 1];
    const email = normalizeAuthEmail_(values[columns.Email - 1]);
    const sessionId = String(values[columns.Session_ID - 1] || '');
    if (status !== 'ACTIVE' || !(expiresAt instanceof Date) || expiresAt.getTime() <= Date.now()) {
      sheet.getRange(row, columns.Status).setValue('EXPIRED');
      invalidateSessionCache_(sessionId);
      return { authenticated: false };
    }
    try {
      getRoleProfile_(email);
    } catch (error) {
      sheet.getRange(row, columns.Status).setValue('REVOKED');
      invalidateSessionCache_(sessionId);
      return { authenticated: false };
    }
    const nextRefreshToken = createRandomToken_();
    const nextExpiry = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS_ * 24 * 60 * 60 * 1000);
    sheet.getRange(row, columns.Refresh_Token_Hash).setValue(hashRefreshToken_(nextRefreshToken));
    sheet.getRange(row, columns.Expires_At).setValue(nextExpiry);
    const cache = getAuthSessionCache_();
    if (cache && sessionId) {
      cache.put('erp-sid:' + sessionId, JSON.stringify({
        email: email,
        status: 'ACTIVE',
        expiresAt: nextExpiry.getTime(),
      }), 25);
    }
    return {
      authenticated: true,
      accessToken: createAccessToken_(email, sessionId),
      refreshToken: nextRefreshToken,
      email: email,
    };
  } finally {
    lock.releaseLock();
  }
}

function revokeErpSession_(refreshToken) {
  if (typeof refreshToken !== 'string' || !refreshToken) return { signedOut: true };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getPrivateAuthSheet_('Auth_Sessions');
    const columns = getHeaderMap_(sheet);
    const row = findSheetRowByValue_(sheet, 'Refresh_Token_Hash', hashRefreshToken_(refreshToken), true);
    if (row) {
      const sessionId = String(sheet.getRange(row, columns.Session_ID).getValue() || '');
      sheet.getRange(row, columns.Status).setValue('REVOKED');
      invalidateSessionCache_(sessionId);
    }
    return { signedOut: true };
  } finally {
    lock.releaseLock();
  }
}

function verifyErpAccessToken_(token) {
  if (typeof token !== 'string' || token.length > 4096) {
    throw authError_('Your ERP session is invalid or expired. Please sign in again.', 'UNAUTHENTICATED');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw authError_('Your ERP session is invalid or expired. Please sign in again.', 'UNAUTHENTICATED');
  }
  let header;
  let claims;
  try {
    header = JSON.parse(base64UrlDecode_(parts[0]));
    claims = JSON.parse(base64UrlDecode_(parts[1]));
  } catch (error) {
    throw authError_('Your ERP session is invalid or expired. Please sign in again.', 'UNAUTHENTICATED');
  }
  if (header.alg !== 'HS256' || header.typ !== 'JWT') {
    throw authError_('Your ERP session uses an unsupported signature.', 'UNAUTHENTICATED');
  }
  const secrets = getAuthSecrets_();
  const expectedSignature = base64UrlEncode_(
    Utilities.computeHmacSha256Signature(parts[0] + '.' + parts[1], secrets.sessionSecret)
  );
  const now = Math.floor(Date.now() / 1000);
  if (!constantTimeEqual_(expectedSignature, parts[2])
    || claims.iss !== 'mahalaxmi-erp'
    || claims.aud !== 'erp'
    || claims.typ !== 'access'
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(claims.sub || ''))
    || !claims.sid
    || !Number.isFinite(Number(claims.iat))
    || Number(claims.iat) > now + 60
    || !Number.isFinite(Number(claims.exp))
    || Number(claims.exp) <= now) {
    throw authError_('Your ERP session is invalid or expired. Please sign in again.', 'UNAUTHENTICATED');
  }

  const email = normalizeAuthEmail_(claims.sub);
  const sid = String(claims.sid);
  const cache = getAuthSessionCache_();
  const cacheKey = 'erp-sid:' + sid;
  if (cache) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try {
        const entry = JSON.parse(cached);
        if (entry.email === email && entry.status === 'ACTIVE' && Number(entry.expiresAt) > Date.now()) {
          return { email: email };
        }
      } catch (error) { /* fall through to sheet */ }
    }
  }
  const sheet = getPrivateAuthSheet_('Auth_Sessions');
  const columns = getHeaderMap_(sheet);
  const row = findSheetRowByValue_(sheet, 'Session_ID', sid, true);
  if (!row) throw authError_('Your ERP session is no longer active. Please sign in again.', 'UNAUTHENTICATED');
  const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  const expiresAt = values[columns.Expires_At - 1];
  if (normalizeAuthEmail_(values[columns.Email - 1]) !== email
    || String(values[columns.Status - 1]).toUpperCase() !== 'ACTIVE'
    || !(expiresAt instanceof Date)
    || expiresAt.getTime() <= Date.now()) {
    throw authError_('Your ERP session is no longer active. Please sign in again.', 'UNAUTHENTICATED');
  }
  if (cache) {
    cache.put(cacheKey, JSON.stringify({
      email: email,
      status: 'ACTIVE',
      expiresAt: expiresAt.getTime(),
    }), 25);
  }
  return { email: email };
}

function createErpSession_(email) {
  const sheet = getPrivateAuthSheet_('Auth_Sessions');
  const sessionId = createRandomToken_();
  const refreshToken = createRandomToken_();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_DAYS_ * 24 * 60 * 60 * 1000);
  sheet.appendRow([
    sessionId,
    email,
    hashRefreshToken_(refreshToken),
    now,
    expiresAt,
    'ACTIVE',
  ]);
  return {
    accessToken: createAccessToken_(email, sessionId),
    refreshToken: refreshToken,
    email: email,
  };
}

function createAccessToken_(email, sessionId) {
  const secrets = getAuthSecrets_();
  const now = Math.floor(Date.now() / 1000);
  const encodedHeader = base64UrlEncode_(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const encodedClaims = base64UrlEncode_(JSON.stringify({
    iss: 'mahalaxmi-erp',
    aud: 'erp',
    typ: 'access',
    sub: email,
    sid: sessionId,
    iat: now,
    exp: now + ACCESS_TOKEN_TTL_SECONDS_,
  }));
  const unsignedToken = encodedHeader + '.' + encodedClaims;
  const signature = Utilities.computeHmacSha256Signature(unsignedToken, secrets.sessionSecret);
  return unsignedToken + '.' + base64UrlEncode_(signature);
}

function getAuthSecrets_() {
  const properties = PropertiesService.getScriptProperties();
  const sessionSecret = properties.getProperty('ERP_SESSION_SECRET');
  const passwordPepper = properties.getProperty('ERP_PASSWORD_PEPPER');
  if (!isValidAuthSecret_(sessionSecret) || !isValidAuthSecret_(passwordPepper)) {
    throw authError_('ERP authentication is not configured. Set ERP_SESSION_SECRET and ERP_PASSWORD_PEPPER in Script Properties.', 'AUTH_NOT_CONFIGURED');
  }
  return { sessionSecret: sessionSecret, passwordPepper: passwordPepper };
}

function getPrivateAuthSheet_(name) {
  const sheet = getSpreadsheet_().getSheetByName(name);
  if (!sheet) {
    throw authError_('Run setupDatabaseSheets() to initialize the private authentication tabs.', 'AUTH_NOT_CONFIGURED');
  }
  return sheet;
}

function derivePasswordHash_(password, salt, pepper) {
  const bytes = Utilities.computeHmacSha256Signature(salt + ':' + password, pepper);
  return bytes.map(function (byte) {
    return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

function hashRefreshToken_(token) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)
    .map(function (byte) {
      return ('0' + ((byte + 256) % 256).toString(16)).slice(-2);
    }).join('');
}

function createRandomToken_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

function base64UrlEncode_(value) {
  return Utilities.base64EncodeWebSafe(value).replace(/=+$/g, '');
}

function base64UrlDecode_(value) {
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(value)).getDataAsString('UTF-8');
}

function constantTimeEqual_(left, right) {
  left = String(left || '');
  right = String(right || '');
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

function normalizeAuthEmail_(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : '';
}

function validateNewPassword_(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new Error('Set a password between 12 and 256 characters.');
  }
}

function isValidAuthSecret_(value) {
  return typeof value === 'string' && value.length >= 32;
}

function getRoleById_(roleId) {
  const sheet = getDataSheet_('Roles');
  const row = findSheetRowByValue_(sheet, 'ID', String(roleId), true);
  if (!row) throw new Error('The requested ERP role does not exist.');
  const headers = getHeaderMap_(sheet);
  const values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  if (String(values[headers.Status - 1] || '').toUpperCase() !== 'ACTIVE') {
    throw new Error('Assign the user to an active ERP role.');
  }
  return { id: String(roleId), name: String(values[headers.Role_Name - 1] || '') };
}

function findSheetRowByValue_(sheet, columnName, value, matchCase) {
  const headers = getHeaderMap_(sheet);
  const column = headers[columnName];
  if (!column || sheet.getLastRow() < 2) return 0;
  const finder = sheet.getRange(2, column, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(value))
    .matchEntireCell(true);
  if (matchCase) finder.matchCase(true);
  const match = finder.findNext();
  return match ? match.getRow() : 0;
}

function revokeAllErpSessions_(email) {
  const sheet = getPrivateAuthSheet_('Auth_Sessions');
  if (sheet.getLastRow() < 2) return;
  const columns = getHeaderMap_(sheet);
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  rows.forEach(function (row, index) {
    if (normalizeAuthEmail_(row[columns.Email - 1]) === email
      && String(row[columns.Status - 1]).toUpperCase() === 'ACTIVE') {
      sheet.getRange(index + 2, columns.Status).setValue('REVOKED');
      invalidateSessionCache_(row[columns.Session_ID - 1]);
    }
  });
}

function cleanupOldErpSessions_() {
  const sheet = getPrivateAuthSheet_('Auth_Sessions');
  if (sheet.getLastRow() < 2) return;
  const columns = getHeaderMap_(sheet);
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  const cutoff = Date.now() - REFRESH_TOKEN_TTL_DAYS_ * 2 * 24 * 60 * 60 * 1000;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const expiry = rows[index][columns.Expires_At - 1];
    const status = String(rows[index][columns.Status - 1] || '').toUpperCase();
    if (status !== 'ACTIVE' || !(expiry instanceof Date) || expiry.getTime() < cutoff) {
      sheet.deleteRow(index + 2);
    }
  }
}

function authError_(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}
