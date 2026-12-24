import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, FileText, ShieldCheck } from 'lucide-react';

type PublicQuestion = {
  id: string;
  prompt: string;
  options: string[];
};

type PublicAssessmentData = {
  candidateName: string;
  roleApplied: string;
  durationMinutes: number;
  docUrl: string;
  questions: PublicQuestion[];
};

export default function CandidateAssessmentPage({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicAssessmentData | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [tabSwitches, setTabSwitches] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState('');
  const submittedRef = useRef(false);
  const answersRef = useRef<Record<string, number>>({});
  const tabsRef = useRef(0);

  answersRef.current = answers;
  tabsRef.current = tabSwitches;

  useEffect(() => {
    let active = true;
    fetch('/api/assessment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'getPublicAssessment', token }),
    })
      .then(async (res) => {
        const json = await res.json() as { data?: PublicAssessmentData; error?: string };
        if (!res.ok || !json.data) throw new Error(json.error || 'Could not load assessment.');
        return json.data;
      })
      .then((assessment) => {
        if (!active) return;
        setData(assessment);
        setSecondsLeft(Math.max(60, Math.round((assessment.durationMinutes || 12) * 60)));
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load assessment.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  const submitNow = useCallback(async (auto = false) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/assessment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submitPublicAssessment',
          token,
          answers: answersRef.current,
          tabSwitches: tabsRef.current,
        }),
      });
      const json = await res.json() as { data?: { message?: string }; error?: string };
      if (!res.ok) throw new Error(json.error || 'Submission failed.');
      setSubmittedMsg(
        auto
          ? 'Time expired — your answers were submitted automatically. Thank you!'
          : (json.data?.message || 'Thank you! Your assessment has been submitted.'),
      );
    } catch (err) {
      submittedRef.current = false;
      setError(err instanceof Error ? err.message : 'Submission failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }, [token]);

  useEffect(() => {
    if (!data || submittedMsg) return;
    const onVisibility = () => {
      if (document.hidden) setTabSwitches((n) => n + 1);
    };
    const onBlur = () => setTabSwitches((n) => n + 1);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [data, submittedMsg]);

  useEffect(() => {
    if (!data || submittedMsg || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void submitNow(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [data, submittedMsg, secondsLeft > 0, submitNow]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formattedTime = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const answeredCount = Object.keys(answers).length;
  const totalCount = data?.questions.length || 0;

  return (
    <main className="assessment-shell">
      <div className="assessment-card">
        <header className="assessment-header">
          <div className="branded-header-left">
            <img src="/mahalaxmi-logo.jpeg" alt="Mahalaxmi Enterprise" className="branded-page-logo is-light" />
            <div>
              <p className="eyebrow">MAHALAXMI ENTERPRISE · HIRING ASSESSMENT</p>
              <h1>{data ? `${data.roleApplied.replace(/_/g, ' ')} Practical Test` : 'Candidate Assessment'}</h1>
              {data && <p>Candidate: <strong>{data.candidateName}</strong> · Single-use proctored test</p>}
            </div>
          </div>
          {data && !submittedMsg && (
            <div className={`assessment-timer ${secondsLeft <= 120 ? 'is-low' : ''}`}>
              <Clock3 size={16} />
              <span>{formattedTime}</span>
            </div>
          )}
        </header>

        {loading && <p className="assessment-status">Loading your assessment securely…</p>}
        {!loading && error && !data && <p className="dialog-error" role="alert">{error}</p>}

        {submittedMsg && (
          <div className="assessment-done">
            <CheckCircle2 size={34} />
            <h2>Assessment Submitted</h2>
            <p>{submittedMsg}</p>
            <small>You may safely close this window. Our HR team will contact you shortly.</small>
          </div>
        )}

        {!loading && data && !submittedMsg && (
          <>
            <div className="assessment-meta-bar">
              <span><ShieldCheck size={14} /> Progress: <strong>{answeredCount} / {totalCount}</strong></span>
              {tabSwitches > 0 && (
                <span className="assessment-warn">
                  <AlertTriangle size={14} /> Tab switches recorded: <strong>{tabSwitches}</strong>
                </span>
              )}
              {data.docUrl && (
                <a href={data.docUrl} target="_blank" rel="noopener noreferrer" className="button secondary small">
                  <FileText size={13} /> Reference Doc <ExternalLink size={12} />
                </a>
              )}
            </div>

            <div
              className="assessment-questions"
              onCopy={(e) => e.preventDefault()}
              onCut={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              {data.questions.map((q, qIdx) => (
                <article key={q.id} className="assessment-question">
                  <h3><span>Q{qIdx + 1}.</span> {q.prompt}</h3>
                  <div className="assessment-options">
                    {q.options.map((opt, oIdx) => {
                      const selected = answers[q.id] === oIdx;
                      return (
                        <label key={oIdx} className={`assessment-option ${selected ? 'is-selected' : ''}`}>
                          <input
                            type="radio"
                            name={q.id}
                            checked={selected}
                            onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: oIdx }))}
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>

            {error && <p className="dialog-error" role="alert">{error}</p>}
            <footer className="assessment-footer">
              <small>Copy/cut is disabled and tab switching is recorded for fair evaluation.</small>
              <button
                type="button"
                className="button primary"
                disabled={submitting}
                onClick={() => {
                  if (answeredCount < totalCount && !window.confirm(`You answered ${answeredCount} of ${totalCount} questions. Submit anyway?`)) {
                    return;
                  }
                  void submitNow(false);
                }}
              >
                {submitting ? 'Submitting…' : 'Submit Assessment'}
              </button>
            </footer>
          </>
        )}
      </div>
    </main>
  );
}
