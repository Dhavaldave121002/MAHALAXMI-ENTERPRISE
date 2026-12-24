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

function loadMeetingSandbox(overrides = {}) {
  const sentEmails = [];
  const audits = [];
  const savedRecords = [];
  const calendarInserts = [];
  const fallbackEvents = [];
  let quota = overrides.quota ?? 50;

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
    Utilities: {
      getUuid: () => 'meet-uuid-1',
      formatDate: (d, _tz, pattern) => {
        if (pattern === 'dd MMM yyyy, hh:mm a') return '25 Dec 2026, 03:30 PM';
        if (pattern === "yyyy-MM-dd'T'HH:mm") return '2026-12-25T15:30';
        return '2026-12-25T15:30:00';
      },
    },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    MailApp: {
      getRemainingDailyQuota: () => quota,
      sendEmail: (opts) => {
        sentEmails.push(opts);
        quota -= 1;
      },
    },
    Calendar: overrides.Calendar !== undefined ? overrides.Calendar : {
      Events: {
        insert: (resource, calId, opts) => {
          calendarInserts.push({ resource, calId, opts });
          return {
            id: 'evt-123',
            htmlLink: 'https://calendar.google.com/calendar/event?eid=evt-123',
            hangoutLink: 'https://meet.google.com/abc-defg-hij',
          };
        },
      },
    },
    CalendarApp: overrides.CalendarApp !== undefined ? overrides.CalendarApp : {
      getDefaultCalendar: () => ({
        createEvent: (title, start, end, opts) => {
          fallbackEvents.push({ title, start, end, opts });
          return { getId: () => 'fallback-evt-1' };
        },
      }),
    },
    getIdentity_: () => 'sales@mahalaxmi.test',
    getRoleProfile_: () => ({ role: 'SALES_TEAM', email: 'sales@mahalaxmi.test' }),
    getPermissionSnapshot_: () => ({
      read: ['Leads', 'Customers', 'Quotations'],
      create: ['Leads'],
      update: ['Leads'],
    }),
    getSpreadsheet_: () => ({ getSheetByName: () => null }),
    appendAuditLog_: (...args) => { audits.push(args); },
    getEmployeeId_: (e) => e,
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(readRepo('Config.gs'), context);
  vm.runInContext(readRepo('Operations.gs'), context);
  context.saveRecord = (payload) => { savedRecords.push(payload); };
  return { context, sentEmails, audits, savedRecords, calendarInserts, fallbackEvents };
}

test('scheduleErpMeeting is registered everywhere and appsscript.json has calendar scope', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    const src = readRepo(file);
    assert.match(src, /scheduleErpMeeting/, `${file} must register scheduleErpMeeting`);
  }
  const manifest = JSON.parse(readRepo('appsscript.json'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/calendar'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'));
});

test('scheduleErpMeeting validates permissions, title, attendees, and duration', () => {
  const { context } = loadMeetingSandbox();
  assert.throws(() => context.scheduleErpMeeting({
    moduleName: 'Finance',
    title: 'Accounts Call',
    startAt: '2026-12-25T15:30',
    attendees: 'buyer@example.com',
  }), /not permitted/i);

  assert.throws(() => context.scheduleErpMeeting({
    moduleName: 'Leads',
    title: '   ',
    startAt: '2026-12-25T15:30',
    attendees: 'buyer@example.com',
  }), /title/i);

  assert.throws(() => context.scheduleErpMeeting({
    moduleName: 'Leads',
    title: 'Product Demo',
    startAt: '2026-12-25T15:30',
    attendees: 'bad-email',
  }), /Invalid attendee/i);

  assert.throws(() => context.scheduleErpMeeting({
    moduleName: 'Leads',
    title: 'Product Demo',
    startAt: '2026-12-25T15:30',
    durationMinutes: 500,
    attendees: 'buyer@example.com',
  }), /duration/i);
});

test('scheduleErpMeeting creates Google Meet via Calendar v3, sends escaped branded email, updates Lead follow-up, and logs audit', () => {
  const { context, sentEmails, audits, savedRecords, calendarInserts } = loadMeetingSandbox();
  const res = context.scheduleErpMeeting({
    moduleName: 'Leads',
    recordId: 'LEAD-9',
    title: 'Bulk Order <script>alert(1)</script> Call',
    startAt: '2026-12-25T15:30',
    durationMinutes: 45,
    attendees: 'Buyer@Example.com, buyer@example.com, team@example.com',
    description: 'Review fabric samples & MOQ.',
    createMeetLink: true,
    sendConfirmationEmail: true,
    updateFollowup: true,
  });

  assert.equal(res.booked, true);
  assert.equal(res.mode, 'CALENDAR_API_V3');
  assert.equal(res.meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal(res.emailSent, true);
  assert.equal(res.followupUpdated, true);
  assert.deepEqual(Array.from(res.attendees), ['buyer@example.com', 'team@example.com']);
  assert.equal(calendarInserts.length, 1);
  assert.equal(calendarInserts[0].opts.conferenceDataVersion, 1);
  assert.equal(calendarInserts[0].opts.sendUpdates, 'all');

  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].htmlBody.includes('<script>'), false);
  assert.match(sentEmails[0].htmlBody, /&lt;script&gt;/);
  assert.match(sentEmails[0].htmlBody, /Join Google Meet/);
  assert.match(sentEmails[0].htmlBody, /https:\/\/meet\.google\.com\/abc-defg-hij/);

  assert.equal(savedRecords.length, 1);
  assert.equal(savedRecords[0].sheetName, 'Leads');
  assert.equal(savedRecords[0].record.Status, 'NEXT_FOLLOWUP');
  assert.equal(savedRecords[0].record.Next_Followup_At, '2026-12-25T15:30');

  assert.equal(audits.length, 1);
  assert.equal(audits[0][1], 'SCHEDULE_MEETING');
});

test('scheduleErpMeeting falls back cleanly to CalendarApp when Calendar v3 service is unavailable', () => {
  const { context, sentEmails, fallbackEvents } = loadMeetingSandbox({ Calendar: undefined });
  const res = context.scheduleErpMeeting({
    moduleName: 'Customers',
    recordId: 'CUST-1',
    title: 'Sample Approval',
    startAt: '2026-12-25T15:30',
    durationMinutes: 30,
    attendees: 'client@example.com',
  });
  assert.equal(res.booked, true);
  assert.equal(res.mode, 'CALENDAR_APP');
  assert.equal(res.meetLink, '');
  assert.match(res.meetNote, /Google Calendar API/i);
  assert.equal(fallbackEvents.length, 1);
  assert.equal(sentEmails.length, 1);
});

test('scheduleErpMeeting blocks unsafe non-HTTPS meet/calendar URLs from email HTML', () => {
  const { context, sentEmails } = loadMeetingSandbox({
    Calendar: {
      Events: {
        insert: () => ({
          id: 'evt-unsafe',
          htmlLink: 'javascript:alert(1)',
          hangoutLink: 'javascript:alert(2)',
        }),
      },
    },
  });
  const res = context.scheduleErpMeeting({
    moduleName: 'Leads',
    title: 'Safe Link Test',
    startAt: '2026-12-25T15:30',
    attendees: 'client@example.com',
  });
  assert.equal(res.meetLink, '');
  assert.equal(res.calendarLink, '');
  assert.equal(sentEmails[0].htmlBody.includes('javascript:'), false);
});

test('ModuleScreen wires Meet button and shares QuickMeetPanel modal with Dashboard', () => {
  const modSrc = readRepo('frontend/src/ModuleScreen.tsx');
  assert.match(modSrc, /const MEETING_SUPPORTED_MODULES = new Set/);
  assert.match(modSrc, /QuickMeetPanel/);
  assert.match(modSrc, /SharedMeetingModal/);

  const appSrc = readRepo('frontend/src/App.tsx');
  assert.match(appSrc, /QuickMeetPanel/);

  const panelSrc = readRepo('frontend/src/QuickMeetPanel.tsx');
  assert.match(panelSrc, /export function MeetingScheduleModal\(/);
  assert.match(panelSrc, /'scheduleErpMeeting'/);
  assert.match(panelSrc, /'getMeetingContactOptions'/);
  assert.match(panelSrc, /'listUpcomingErpMeetings'/);
  assert.match(panelSrc, /Join Google Meet/);
});

test('standalone Team meeting, getMeetingContactOptions, and listUpcomingErpMeetings work securely', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    const src = readRepo(file);
    assert.match(src, /listUpcomingErpMeetings/, `${file} must register listUpcomingErpMeetings`);
    assert.match(src, /getMeetingContactOptions/, `${file} must register getMeetingContactOptions`);
  }

  const { context, calendarInserts } = loadMeetingSandbox({
    Calendar: {
      Events: {
        insert: (resource, calId, opts) => {
          calendarInserts.push({ resource, calId, opts });
          return {
            id: 'evt-team-1',
            htmlLink: 'https://calendar.google.com/event?eid=team1',
            hangoutLink: 'https://meet.google.com/tea-mmee-t01',
          };
        },
        list: () => ({
          items: [{
            id: 'evt-up-1',
            summary: 'Morning Team Sync',
            start: { dateTime: '2026-12-25T10:00:00+05:30' },
            hangoutLink: 'https://meet.google.com/mor-ning-01',
            htmlLink: 'https://calendar.google.com/event?eid=up1',
            attendees: [{ email: 'a@mahalaxmi.test' }, { email: 'b@mahalaxmi.test' }],
          }],
        }),
      },
    },
  });

  const booked = context.scheduleErpMeeting({
    moduleName: 'Team',
    title: 'Morning Standup',
    startAt: '2026-12-25T10:00',
    durationMinutes: 30,
    attendees: 'a@mahalaxmi.test, b@mahalaxmi.test',
  });
  assert.equal(booked.booked, true);
  assert.equal(booked.meetLink, 'https://meet.google.com/tea-mmee-t01');

  const upcoming = context.listUpcomingErpMeetings(5);
  assert.equal(upcoming.mode, 'CALENDAR_API_V3');
  assert.equal(upcoming.meetings.length, 1);
  assert.equal(upcoming.meetings[0].title, 'Morning Team Sync');
  assert.equal(upcoming.meetings[0].attendeeCount, 2);

  const blocked = loadMeetingSandbox({
    getRoleProfile_: () => ({ role: 'BACK_OFFICE', email: 'bo@mahalaxmi.test' }),
    getPermissionSnapshot_: () => ({ read: ['Inventory'], create: [], update: [] }),
  });
  assert.throws(() => blocked.context.scheduleErpMeeting({
    moduleName: 'Team',
    title: 'Unauthorized',
    startAt: '2026-12-25T10:00',
    attendees: 'a@mahalaxmi.test',
  }), /not permitted/i);
  assert.throws(() => blocked.context.listUpcomingErpMeetings(5), /not permitted/i);
  assert.throws(() => blocked.context.getMeetingContactOptions(), /not permitted/i);
  assert.throws(() => blocked.context.cancelErpMeeting('evt-1'), /not permitted/i);
});

test('cancelErpMeeting is registered everywhere, cancels via Calendar v3, and logs audit', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    assert.match(readRepo(file), /cancelErpMeeting/, `${file} must register cancelErpMeeting`);
  }
  const removed = [];
  const { context, audits } = loadMeetingSandbox({
    Calendar: {
      Events: {
        get: () => ({ id: 'evt-del-1', summary: 'Client Demo' }),
        remove: (calId, id, opts) => { removed.push({ calId, id, opts }); },
      },
    },
  });
  const res = context.cancelErpMeeting('evt-del-1');
  assert.equal(res.cancelled, true);
  assert.equal(res.title, 'Client Demo');
  assert.equal(removed.length, 1);
  assert.equal(removed[0].opts.sendUpdates, 'all');
  assert.equal(audits[0][1], 'CANCEL_MEETING');
});

test('branded Meeting Lobby creates hashed token, embeds logo & Open Meeting Room button, leaks zero PII, and hides link on cancel', () => {
  const lobbySheets = {};
  let uuidSeq = 0;
  const makeSheet = (headers = []) => {
    const rows = headers.length ? [headers.slice()] : [];
    return {
      rows,
      getLastRow: () => rows.length,
      getLastColumn: () => (rows[0] ? rows[0].length : 0),
      setFrozenRows: () => {},
      hideSheet: () => {},
      appendRow: (r) => { rows.push(r.slice()); },
      getRange: (r, c, nr, nc) => ({
        getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
        setValues: (vals) => {
          vals.forEach((vRow, i) => {
            const target = rows[r - 1 + i] || [];
            vRow.forEach((val, j) => { target[c - 1 + j] = val; });
            rows[r - 1 + i] = target;
          });
        },
        setValue: (val) => { rows[r - 1][c - 1] = val; },
      }),
    };
  };

  const { context, sentEmails } = loadMeetingSandbox({
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, text) => Array.from(String(text)).map((ch, idx) => (ch.charCodeAt(0) + idx) % 127),
      getUuid: () => `meetlobby-${++uuidSeq}-${'z'.repeat(20)}`,
      formatDate: () => '25 Dec 2026, 03:30 PM',
    },
    getSpreadsheet_: () => ({
      getSheetByName: (name) => lobbySheets[name] || null,
      insertSheet: (name) => {
        const s = makeSheet();
        lobbySheets[name] = s;
        return s;
      },
    }),
    getHeaderMap_: (sheet) => {
      const m = {};
      (sheet.rows[0] || []).forEach((h, i) => { if (h) m[h] = i + 1; });
      return m;
    },
  });

  const booked = context.scheduleErpMeeting({
    moduleName: 'Team',
    title: 'VIP Buyer Call',
    startAt: '2026-12-25T15:30',
    durationMinutes: 30,
    attendees: 'secretbuyer@example.com',
    description: 'Wholesale fabric pricing',
    appOrigin: 'https://mahalaxmi-enterprise-yabd.vercel.app',
  });

  assert.match(booked.lobbyUrl, /^https:\/\/mahalaxmi-enterprise-yabd\.vercel\.app\/m\/[A-Za-z0-9]{10,12}$/);
  assert.match(sentEmails[0].htmlBody, /mahalaxmi-logo\.jpeg/);
  assert.match(sentEmails[0].htmlBody, /Open Meeting Room/);

  const rawToken = decodeURIComponent(booked.lobbyUrl.split('/m/')[1]);
  const pub = context.getPublicMeeting_(rawToken);
  assert.equal(pub.title, 'VIP Buyer Call');
  assert.equal(pub.meetLink, 'https://meet.google.com/abc-defg-hij');
  assert.equal(pub.status, 'ACTIVE');
  assert.equal(pub.attendees, undefined);
  assert.equal(JSON.stringify(pub).includes('secretbuyer@example.com'), false);

  // Cancel invalidates lobby Meet link immediately
  context.markMeetingLobbyCancelled_(booked.eventId);
  const afterCancel = context.getPublicMeeting_(rawToken);
  assert.equal(afterCancel.status, 'CANCELLED');
  assert.equal(afterCancel.meetLink, '');

  // Verify frontend & API wiring
  assert.match(readRepo('WebApp.gs'), /getPublicMeeting/);
  assert.match(readRepo('frontend/api/assessment.js'), /getPublicMeeting/);
  assert.match(readRepo('frontend/src/App.tsx'), /MeetingLobbyPage/);
  assert.match(readRepo('frontend/src/MeetingLobbyPage.tsx'), /mahalaxmi-logo\.jpeg/);
  assert.match(readRepo('frontend/src/CandidateAssessmentPage.tsx'), /mahalaxmi-logo\.jpeg/);
});
