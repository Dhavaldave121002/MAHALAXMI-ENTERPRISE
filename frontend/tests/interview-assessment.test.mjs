import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

function createFakeSheet(headers) {
  const rows = [headers.slice()];
  return {
    rows,
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    setFrozenRows: () => {},
    hideSheet: () => {},
    appendRow: (row) => { rows.push(row.slice()); },
    getRange: (r, c, nr, nc) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
      setValues: (vals) => {
        vals.forEach((vRow, i) => {
          const target = rows[r - 1 + i] || [];
          vRow.forEach((val, j) => { target[c - 1 + j] = val; });
          rows[r - 1 + i] = target;
        });
      },
    }),
  };
}

function loadInterviewSandbox(overrides = {}) {
  const sheets = {};
  const sentEmails = [];
  const audits = [];
  let uuidCounter = 0;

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
    isNaN,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: (_alg, text) => Array.from(crypto.createHash('sha256').update(String(text)).digest()),
      getUuid: () => `uuid-${++uuidCounter}-${'a'.repeat(24)}`,
      formatDate: () => '2026-12-25T11:00',
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k === 'ADMIN_EMAILS' ? 'admin@mahalaxmi.test' : ''),
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    },
    MailApp: {
      getRemainingDailyQuota: () => 50,
      sendEmail: (opts) => { sentEmails.push(opts); },
    },
    getSpreadsheet_: () => ({
      getSheetByName: (name) => sheets[name] || null,
      insertSheet: (name) => {
        const s = createFakeSheet([]);
        sheets[name] = s;
        return s;
      },
    }),
    getHeaderMap_: (sheet) => {
      const map = {};
      (sheet.rows[0] || []).forEach((h, i) => { if (h) map[h] = i + 1; });
      return map;
    },
    requireAdmin_: () => 'admin@mahalaxmi.test',
    getEmployeeId_: (e) => e,
    getEmailList_: (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean),
    appendAuditLog_: (...args) => { audits.push(args); },
    ...overrides,
  };
  vm.createContext(context);
  vm.runInContext(readRepo('Config.gs'), context);
  vm.runInContext(readRepo('Operations.gs'), context);
  vm.runInContext(readRepo('Interview.gs'), context);
  context.scheduleErpMeeting = () => ({
    booked: true,
    meetLink: 'https://meet.google.com/int-view-001',
    calendarLink: 'https://calendar.google.com/event?eid=iv1',
    whenLabel: '25 Dec 2026, 11:00 AM',
    meetNote: '',
  });
  return { context, sheets, sentEmails, audits };
}

test('interview actions are registered across backend, proxy, assessment API, vite dev, and client API', () => {
  for (const file of ['WebApp.gs', 'frontend/api/erp.js', 'frontend/vite.config.ts', 'frontend/src/api.ts']) {
    const src = readRepo(file);
    assert.match(src, /createInterviewAssessment/, `${file} must register createInterviewAssessment`);
    assert.match(src, /listInterviewAssessments/, `${file} must register listInterviewAssessments`);
  }
  const webApp = readRepo('WebApp.gs');
  assert.match(webApp, /getPublicAssessment/);
  assert.match(webApp, /submitPublicAssessment/);
  const assessmentApi = readRepo('frontend/api/assessment.js');
  assert.match(assessmentApi, /Sec-Fetch-Site/i);
  assert.match(assessmentApi, /getPublicAssessment/);
  assert.match(assessmentApi, /submitPublicAssessment/);
});

test('createInterviewAssessment creates hashed token, schedules Meet, sends branded invite, never leaks answer key', () => {
  const { context, sentEmails, audits } = loadInterviewSandbox();
  const created = context.createInterviewAssessment({
    candidateName: 'Rahul Patel',
    candidateEmail: 'Rahul@Example.com',
    roleApplied: 'SALES',
    interviewAt: '2026-12-25T11:00',
    docUrl: 'https://docs.google.com/document/d/demo-doc',
    durationMinutes: 12,
    appOrigin: 'https://mahalaxmi-enterprise-yabd.vercel.app',
  });

  assert.equal(created.roleApplied, 'SALES');
  assert.equal(created.questionCount, 6);
  assert.equal(created.meetLink, 'https://meet.google.com/int-view-001');
  assert.equal(created.emailSent, true);
  assert.match(created.testUrl, /\/t\/[A-Z0-9]{10}$/);
  assert.equal(created.difficultyMix.easy + created.difficultyMix.medium + created.difficultyMix.hard, 6);
  assert.equal(sentEmails.length, 1);
  assert.match(sentEmails[0].htmlBody, /Join Google Meet/);
  assert.match(sentEmails[0].htmlBody, /Start Assessment Test/);
  assert.match(sentEmails[0].htmlBody, /Open Interview Doc/);
  assert.equal(audits[0][1], 'CREATE_INTERVIEW_ASSESSMENT');

  // Public fetch NEVER exposes answer keys!
  const pub = context.getPublicAssessment_(created.testToken);
  assert.equal(pub.candidateName, 'Rahul Patel');
  assert.equal(pub.questions.length, 6);
  pub.questions.forEach((q) => {
    assert.equal(q.answer, undefined);
    assert.equal(q.options.length, 4);
  });

  // Grade cleanly using shuffled indices — find real correct option from bank OR dynamic generated map
  const headers = context.getHeaderMap_(context.ensureInterviewSheet_());
  const genJson = context.ensureInterviewSheet_().rows[1][headers.Generated_Questions_JSON - 1];
  const genMap = JSON.parse(genJson || '{}');
  const answers = {};
  pub.questions.forEach((q) => {
    const bankQ = genMap[q.id] || context.findQuestionById_(q.id);
    const correctText = bankQ.options[bankQ.answer];
    answers[q.id] = q.options.indexOf(correctText);
  });

  const sub = context.submitPublicAssessment_(created.testToken, answers, 2);
  assert.equal(sub.submitted, true);

  // Duplicate submit blocked!
  assert.throws(() => context.submitPublicAssessment_(created.testToken, answers, 0), /already been submitted/i);
  // Re-opening submitted test blocked!
  assert.throws(() => context.getPublicAssessment_(created.testToken), /already been submitted/i);

  const list = context.listInterviewAssessments();
  assert.equal(list.assessments.length, 1);
  assert.equal(list.assessments[0].status, 'SUBMITTED');
  assert.equal(list.assessments[0].score, 6);
  assert.equal(list.assessments[0].percentage, 100);
  assert.equal(list.assessments[0].verdict, 'PASS');
  assert.equal(list.assessments[0].tabSwitches, 2);
});

test('experience levels auto-adjust question counts, pass cutoff, dynamic questions, and REVIEW verdict on high tab switches', () => {
  const { context } = loadInterviewSandbox();
  const intern = context.createInterviewAssessment({
    candidateName: 'Intern One',
    candidateEmail: 'intern@example.com',
    roleApplied: 'ACCOUNTS',
    experienceLevel: 'INTERN',
    scheduleMeet: false,
    sendInviteEmail: false,
  });
  assert.equal(intern.experienceLevel, 'INTERN');
  assert.equal(intern.questionCount, 5);
  assert.equal(intern.dynamicQuestionCount, 1);
  assert.equal(intern.durationMinutes, 10);
  assert.equal(intern.passCutoff, 60);

  const senior = context.createInterviewAssessment({
    candidateName: 'Senior One',
    candidateEmail: 'senior@example.com',
    roleApplied: 'PRODUCTION',
    experienceLevel: 'EXPERIENCED',
    scheduleMeet: false,
    sendInviteEmail: false,
  });
  assert.equal(senior.experienceLevel, 'EXPERIENCED');
  assert.equal(senior.questionCount, 8);
  assert.equal(senior.dynamicQuestionCount, 3);
  assert.equal(senior.durationMinutes, 15);
  assert.equal(senior.passCutoff, 75);

  // High tab switches automatically flags verdict as REVIEW even with answers
  context.submitPublicAssessment_(senior.testToken, {}, 4);
  const list = context.listInterviewAssessments();
  const seniorRow = list.assessments.find((a) => a.candidateName === 'Senior One');
  assert.equal(seniorRow.verdict, 'REVIEW');
  assert.equal(seniorRow.tabSwitches, 4);
});

test('all 10 roles including Graphic Design, HR, Customer Support, and Dispatch generate mixed Easy/Medium/Hard tests with short URLs', () => {
  const { context } = loadInterviewSandbox();
  for (const role of ['GRAPHIC_DESIGN', 'HR', 'CUSTOMER_SUPPORT', 'DISPATCH', 'ECOMMERCE', 'SALES', 'ACCOUNTS', 'PRODUCTION', 'STORE', 'BACK_OFFICE']) {
    const res = context.createInterviewAssessment({
      candidateName: `${role} Candidate`,
      candidateEmail: `${role.toLowerCase()}@example.com`,
      roleApplied: role,
      experienceLevel: 'JUNIOR',
      scheduleMeet: false,
      sendInviteEmail: false,
      appOrigin: 'https://mahalaxmi-enterprise-yabd.vercel.app',
    });
    assert.equal(res.roleApplied, role);
    assert.equal(res.questionCount, 6);
    assert.match(res.testUrl, /^https:\/\/mahalaxmi-enterprise-yabd\.vercel\.app\/t\/[2-9A-HJ-NP-Z]{10}$/);
    assert.ok(res.difficultyMix.easy >= 1, `${role} must include EASY question`);
    assert.ok(res.difficultyMix.medium >= 1, `${role} must include MEDIUM question`);
    assert.ok(res.difficultyMix.hard >= 1, `${role} must include HARD question`);
  }
});

test('createInterviewAssessment rejects non-admin and unsafe doc URLs', () => {
  const nonAdmin = loadInterviewSandbox({
    requireAdmin_: () => { throw new Error('Administrator access is required for this operation.'); },
  });
  assert.throws(() => nonAdmin.context.createInterviewAssessment({
    candidateName: 'Test',
    candidateEmail: 'a@b.com',
  }), /Administrator/i);

  const admin = loadInterviewSandbox();
  assert.throws(() => admin.context.createInterviewAssessment({
    candidateName: 'Test',
    candidateEmail: 'a@b.com',
    docUrl: 'javascript:alert(1)',
  }), /https:\/\//i);
});

test('App.tsx, InterviewHubPanel, and CandidateAssessmentPage are wired cleanly', () => {
  const appSrc = readRepo('frontend/src/App.tsx');
  assert.match(appSrc, /CandidateAssessmentPage/);
  assert.match(appSrc, /InterviewHubPanel/);
  assert.ok(appSrc.includes('\\/t\\/') || appSrc.includes('/t/'));
  assert.match(appSrc, /get\('assessment'\)/);

  const pageSrc = readRepo('frontend/src/CandidateAssessmentPage.tsx');
  assert.match(pageSrc, /visibilitychange/);
  assert.match(pageSrc, /\/api\/assessment/);
  assert.match(pageSrc, /onCopy/);
});
