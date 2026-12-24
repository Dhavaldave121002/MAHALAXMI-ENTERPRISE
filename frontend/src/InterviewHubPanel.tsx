import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileText,
  UserCheck,
  Video,
} from 'lucide-react';
import { callErp } from './api';
import { defaultNextMeetingSlot } from './QuickMeetPanel';
import type { UiLanguage } from './i18n';

type AssessmentItem = {
  id: string;
  candidateName: string;
  candidateEmail: string;
  roleApplied: string;
  meetLink: string;
  calendarLink: string;
  docUrl: string;
  interviewAt: string;
  durationMinutes: number;
  experienceLevel?: string;
  passCutoff?: number;
  verdict?: string;
  score: number;
  maxScore: number;
  percentage: number;
  tabSwitches: number;
  status: string;
  submittedAt: string;
  createdAt: string;
};

type CreateAssessmentResult = {
  id: string;
  candidateName: string;
  roleApplied: string;
  experienceLevel?: string;
  passCutoff?: number;
  questionCount: number;
  dynamicQuestionCount?: number;
  difficultyMix?: { easy: number; medium: number; hard: number };
  durationMinutes: number;
  meetLink: string;
  lobbyUrl?: string;
  docUrl: string;
  whenLabel: string;
  testUrl: string;
  emailSent: boolean;
  meetNote: string;
};

const EXPERIENCE_LEVELS = [
  { key: 'INTERN', label: 'Intern / Fresher (5 Q · 10m · 60% pass)', duration: '10' },
  { key: 'JUNIOR', label: 'Junior 1-2 yrs (6 Q · 12m · 65% pass)', duration: '12' },
  { key: 'EXPERIENCED', label: 'Experienced 3+ yrs (8 Q · 15m · 75% pass)', duration: '15' },
];
const INTERVIEW_ROLES = [
  { key: 'SALES', label: 'Sales & B2B CRM' },
  { key: 'ECOMMERCE', label: 'E-commerce & Marketplaces' },
  { key: 'GRAPHIC_DESIGN', label: 'Graphic Design & Catalog' },
  { key: 'HR', label: 'HR & Recruitment' },
  { key: 'ACCOUNTS', label: 'Accounts & GST' },
  { key: 'PRODUCTION', label: 'Production & QC' },
  { key: 'STORE', label: 'Store & Inventory' },
  { key: 'DISPATCH', label: 'Dispatch & Logistics' },
  { key: 'CUSTOMER_SUPPORT', label: 'Customer Support & Returns' },
  { key: 'BACK_OFFICE', label: 'Back Office & Operations' },
];

export default function InterviewHubPanel({
  accessToken,
}: {
  accessToken: string;
  language: UiLanguage;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'schedule' | 'results'>('schedule');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PENDING' | 'PASS' | 'REVIEW' | 'FAIL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [roleApplied, setRoleApplied] = useState('SALES');
  const [experienceLevel, setExperienceLevel] = useState('JUNIOR');
  const [interviewAt, setInterviewAt] = useState(() => defaultNextMeetingSlot(120));
  const [meetDurationMinutes, setMeetDurationMinutes] = useState('30');
  const [durationMinutes, setDurationMinutes] = useState('12');
  const [docUrl, setDocUrl] = useState('');
  const [scheduleMeet, setScheduleMeet] = useState(true);
  const [sendInviteEmail, setSendInviteEmail] = useState(true);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<CreateAssessmentResult | null>(null);
  const [copiedKey, setCopiedKey] = useState('');
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['interview-assessments'],
    queryFn: ({ signal }) => callErp<{ assessments: AssessmentItem[] }>(accessToken, 'listInterviewAssessments', [], signal),
    enabled: open && Boolean(accessToken),
    staleTime: 30_000,
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: () => callErp<CreateAssessmentResult>(accessToken, 'createInterviewAssessment', [{
      candidateName: candidateName.trim(),
      candidateEmail: candidateEmail.trim(),
      roleApplied,
      experienceLevel,
      interviewAt,
      meetDurationMinutes: Number(meetDurationMinutes) || 30,
      durationMinutes: Number(durationMinutes) || 12,
      docUrl: docUrl.trim(),
      scheduleMeet,
      sendInviteEmail,
      appOrigin: window.location.origin,
    }]),
    onSuccess: (res) => {
      setCreated(res);
      setCandidateName('');
      setCandidateEmail('');
      setDocUrl('');
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['interview-assessments'] });
      void queryClient.invalidateQueries({ queryKey: ['upcoming-meetings'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not create interview invite.'),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    createMutation.mutate();
  }

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2000);
    } catch { /* ignore clipboard errors */ }
  }

  const assessments = listQuery.data?.assessments || [];
  const counts = assessments.reduce(
    (acc, item) => {
      if (item.status === 'SUBMITTED') {
        if (item.verdict === 'PASS') acc.pass += 1;
        else if (item.verdict === 'REVIEW') acc.review += 1;
        else acc.fail += 1;
      } else {
        acc.pending += 1;
      }
      return acc;
    },
    { pending: 0, pass: 0, review: 0, fail: 0 },
  );
  const needle = searchQuery.trim().toLowerCase();
  const filteredAssessments = assessments.filter((item) => {
    const matchFilter = filterStatus === 'ALL'
      || (filterStatus === 'PENDING' && item.status !== 'SUBMITTED')
      || (filterStatus === 'PASS' && item.status === 'SUBMITTED' && item.verdict === 'PASS')
      || (filterStatus === 'REVIEW' && item.status === 'SUBMITTED' && item.verdict === 'REVIEW')
      || (filterStatus === 'FAIL' && item.status === 'SUBMITTED' && item.verdict === 'FAIL');
    const matchSearch = !needle
      || item.candidateName.toLowerCase().includes(needle)
      || item.candidateEmail.toLowerCase().includes(needle)
      || item.roleApplied.toLowerCase().includes(needle);
    return matchFilter && matchSearch;
  });

  return (
    <section className="assistant-panel interview-hub-panel" aria-label="Interview and Assessment Hub">
      <button type="button" className="assistant-toggle" onClick={() => setOpen((v) => !v)}>
        <span className="assistant-title">
          <UserCheck size={16} />
          <b>Interview & Hiring Test Hub</b>
          <small>Schedule Google Meet + Docs + Anti-AI timed MCQ test & auto-scoring</small>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <div className="assistant-body">
          <div className="interview-tabs">
            <button type="button" className={`assistant-chip ${tab === 'schedule' ? 'is-active' : ''}`} onClick={() => setTab('schedule')}>
              <CalendarPlus size={12} /> Schedule Interview & Test
            </button>
            <button type="button" className={`assistant-chip ${tab === 'results' ? 'is-active' : ''}`} onClick={() => setTab('results')}>
              <ClipboardCheck size={12} /> Candidates & Scores ({assessments.length})
            </button>
          </div>

          {tab === 'schedule' && (
            <form onSubmit={submit} className="form-grid">
              <div className="field">
                <label className="required" htmlFor="iv-name">Candidate Name</label>
                <input id="iv-name" type="text" required value={candidateName} onChange={(e) => setCandidateName(e.target.value)} placeholder="e.g., Rahul Patel" />
              </div>
              <div className="field">
                <label className="required" htmlFor="iv-email">Candidate Email</label>
                <input id="iv-email" type="email" required value={candidateEmail} onChange={(e) => setCandidateEmail(e.target.value)} placeholder="candidate@gmail.com" />
              </div>
              <div className="field">
                <label htmlFor="iv-role">Role Question Bank</label>
                <select id="iv-role" value={roleApplied} onChange={(e) => setRoleApplied(e.target.value)}>
                  {INTERVIEW_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="iv-level">Experience Level (Auto-Sets Test)</label>
                <select
                  id="iv-level"
                  value={experienceLevel}
                  onChange={(e) => {
                    const nextLevel = e.target.value;
                    setExperienceLevel(nextLevel);
                    const matched = EXPERIENCE_LEVELS.find((l) => l.key === nextLevel);
                    if (matched) setDurationMinutes(matched.duration);
                  }}
                >
                  {EXPERIENCE_LEVELS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="iv-test-dur">Test Duration (min)</label>
                <select id="iv-test-dur" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)}>
                  <option value="8">8 min (fast)</option>
                  <option value="10">10 min (intern)</option>
                  <option value="12">12 min (junior)</option>
                  <option value="15">15 min (experienced)</option>
                  <option value="20">20 min</option>
                  <option value="30">30 min</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="iv-date">Interview Date & Time</label>
                <input id="iv-date" type="datetime-local" value={interviewAt} onChange={(e) => setInterviewAt(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="iv-meet-dur">Meet Duration</label>
                <select id="iv-meet-dur" value={meetDurationMinutes} onChange={(e) => setMeetDurationMinutes(e.target.value)}>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="45">45 min</option>
                  <option value="60">60 min</option>
                </select>
              </div>
              <div className="field full">
                <label htmlFor="iv-doc">Resume / Job Description Google Doc Link (optional)</label>
                <input id="iv-doc" type="url" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="https://docs.google.com/document/d/..." />
              </div>
              <div className="field full meeting-options">
                <label className="meeting-checkbox">
                  <input type="checkbox" checked={scheduleMeet} onChange={(e) => setScheduleMeet(e.target.checked)} />
                  <span>Book Google Meet & Calendar invite automatically</span>
                </label>
                <label className="meeting-checkbox">
                  <input type="checkbox" checked={sendInviteEmail} onChange={(e) => setSendInviteEmail(e.target.checked)} />
                  <span>Email candidate branded invite with Meet, Doc & single-use Test link</span>
                </label>
              </div>
              {error && <p className="dialog-error full" role="alert">{error}</p>}
              <div className="field full">
                <button type="submit" className="button primary" disabled={createMutation.isPending}>
                  <CalendarPlus size={14} /> {createMutation.isPending ? 'Creating…' : 'Create Interview + Anti-AI Test'}
                </button>
              </div>

              {created && (
                <div className="field full meeting-confirmed-card">
                  <div className="meeting-confirmed-head">
                    <ClipboardCheck size={17} />
                    <div>
                      <b>{created.candidateName} ({created.roleApplied} · {created.experienceLevel || 'JUNIOR'}) — Ready!</b>
                      <small>
                        {created.questionCount} unique MCQs
                        {created.difficultyMix ? ` (Easy: ${created.difficultyMix.easy} · Med: ${created.difficultyMix.medium} · Hard: ${created.difficultyMix.hard})` : ''}
                        {' · '}{created.durationMinutes} min · Pass ≥ {created.passCutoff || 65}%
                        {created.emailSent ? ' · Invite emailed!' : ''}
                      </small>
                    </div>
                  </div>
                  {created.lobbyUrl && (
                    <div className="meeting-link-box">
                      <CalendarPlus size={14} />
                      <a href={created.lobbyUrl} target="_blank" rel="noopener noreferrer">{created.lobbyUrl}</a>
                      <button type="button" className="button secondary small" onClick={() => { void copyText(created.lobbyUrl || '', 'lobby'); }}>
                        <Copy size={12} /> {copiedKey === 'lobby' ? 'Copied' : 'Copy Room'}
                      </button>
                    </div>
                  )}
                  {created.testUrl && (
                    <div className="meeting-link-box">
                      <FileText size={14} />
                      <a href={created.testUrl} target="_blank" rel="noopener noreferrer">{created.testUrl}</a>
                      <button type="button" className="button secondary small" onClick={() => { void copyText(created.testUrl, 'test'); }}>
                        <Copy size={12} /> {copiedKey === 'test' ? 'Copied' : 'Copy Test Link'}
                      </button>
                    </div>
                  )}
                  {created.meetLink && (
                    <div className="meeting-link-box">
                      <Video size={14} />
                      <a href={created.meetLink} target="_blank" rel="noopener noreferrer">{created.meetLink}</a>
                      <button type="button" className="button secondary small" onClick={() => { void copyText(created.meetLink, 'meet'); }}>
                        <Copy size={12} /> {copiedKey === 'meet' ? 'Copied' : 'Copy Meet'}
                      </button>
                    </div>
                  )}
                  {created.meetNote && <p className="meeting-note">{created.meetNote}</p>}
                </div>
              )}
            </form>
          )}

          {tab === 'results' && (
            <div className="interview-results-list">
              <div className="interview-summary-bar" aria-label="Filter candidates by result">
                <button type="button" className={`assistant-chip ${filterStatus === 'ALL' ? 'is-active' : ''}`} onClick={() => setFilterStatus('ALL')}>
                  All ({assessments.length})
                </button>
                <button type="button" className={`assistant-chip ${filterStatus === 'PENDING' ? 'is-active' : ''}`} onClick={() => setFilterStatus('PENDING')}>
                  Pending ({counts.pending})
                </button>
                <button type="button" className={`assistant-chip is-pass ${filterStatus === 'PASS' ? 'is-active' : ''}`} onClick={() => setFilterStatus('PASS')}>
                  Pass ({counts.pass})
                </button>
                <button type="button" className={`assistant-chip is-review ${filterStatus === 'REVIEW' ? 'is-active' : ''}`} onClick={() => setFilterStatus('REVIEW')}>
                  Review ({counts.review})
                </button>
                <button type="button" className={`assistant-chip is-fail ${filterStatus === 'FAIL' ? 'is-active' : ''}`} onClick={() => setFilterStatus('FAIL')}>
                  Fail ({counts.fail})
                </button>
              </div>
              {assessments.length > 0 && (
                <input
                  type="search"
                  className="interview-search"
                  placeholder="Quick search candidate name, email, or role…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              )}
              {listQuery.isLoading && <p className="meet-hub-banner">Loading candidates…</p>}
              {!listQuery.isLoading && filteredAssessments.length === 0 && (
                <p className="integration-card">
                  {assessments.length === 0
                    ? 'No interview assessments created yet. Use the Schedule tab to invite a candidate.'
                    : 'No candidates match this filter.'}
                </p>
              )}
              {filteredAssessments.map((item) => (
                <article key={item.id} className="meet-upcoming-item interview-result-row">
                  <div>
                    <b>{item.candidateName} · <span>{item.roleApplied.replace(/_/g, ' ')} · {item.experienceLevel || 'JUNIOR'}</span></b>
                    <small>
                      {item.candidateEmail}
                      {item.interviewAt ? ` · ${item.interviewAt}` : ''}
                    </small>
                    <div className="interview-badges">
                      <span className={`integration-badge ${item.status === 'SUBMITTED' ? 'is-live' : ''}`}>
                        {item.status === 'INVITED' ? 'WAITING FOR TEST'
                          : item.status === 'IN_PROGRESS' ? 'TAKING TEST NOW'
                            : item.status}
                      </span>
                      {item.status === 'SUBMITTED' && (
                        <span className={`integration-badge ${item.verdict === 'PASS' ? 'is-live' : item.verdict === 'FAIL' ? 'is-fail' : ''}`}>
                          {item.verdict === 'PASS' ? 'PASS · Recommended'
                            : item.verdict === 'REVIEW' ? 'REVIEW · Check Tabs'
                              : item.verdict === 'FAIL' ? 'FAIL · Below Cutoff'
                                : 'DONE'} · {item.score}/{item.maxScore} ({item.percentage}%)
                        </span>
                      )}
                      {item.tabSwitches > 0 && (
                        <span className="interview-flag"><AlertTriangle size={11} /> {item.tabSwitches} tab switch{item.tabSwitches > 1 ? 'es' : ''}</span>
                      )}
                    </div>
                  </div>
                  <div className="meet-upcoming-links">
                    {item.docUrl && (
                      <a href={item.docUrl} target="_blank" rel="noopener noreferrer" className="button secondary small">
                        <FileText size={12} /> Doc
                      </a>
                    )}
                    {item.meetLink && (
                      <a href={item.meetLink} target="_blank" rel="noopener noreferrer" className="button primary small">
                        <ExternalLink size={12} /> Meet
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
