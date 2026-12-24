import { useEffect, useState } from 'react';
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  FileText,
  Mic,
  ShieldCheck,
  Video,
  XCircle,
} from 'lucide-react';

type PublicMeetingData = {
  title: string;
  startIso: string;
  whenLabel: string;
  durationMinutes: number;
  agenda: string;
  meetLink: string;
  calendarLink: string;
  docUrl: string;
  hostLabel: string;
  status: string;
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m`;
  return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
}

export default function MeetingLobbyPage({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicMeetingData | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/assessment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'getPublicMeeting', token }),
    })
      .then(async (res) => {
        const json = (await res.json()) as { data?: PublicMeetingData; error?: string };
        if (!res.ok || !json.data) throw new Error(json.error || 'Could not load meeting room.');
        return json.data;
      })
      .then((meeting) => {
        if (!active) return;
        setData(meeting);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load meeting room.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!data || data.status === 'CANCELLED') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [data]);

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2000);
    } catch { /* ignore clipboard errors */ }
  }

  const startMs = data?.startIso ? new Date(data.startIso).getTime() : NaN;
  const hasStart = Number.isFinite(startMs);
  const diffMs = hasStart ? startMs - nowMs : 0;
  const endMs = hasStart ? startMs + ((data?.durationMinutes || 30) * 60_000) : NaN;
  const isCancelled = data?.status === 'CANCELLED';
  const isLive = hasStart && diffMs <= 10 * 60_000 && nowMs <= endMs + 15 * 60_000;
  const isPast = hasStart && nowMs > endMs + 15 * 60_000;

  return (
    <main className="assessment-shell lobby-shell">
      <div className="assessment-card lobby-card">
        <div className="lobby-brand-banner">
          <img src="/mahalaxmi-logo.jpeg" alt="Mahalaxmi Enterprise" className="branded-page-logo" />
          <div>
            <p className="lobby-eyebrow">MAHALAXMI ENTERPRISE · OFFICIAL MEETING ROOM</p>
            <h1>{data ? data.title : 'Meeting Room'}</h1>
            <small>
              <ShieldCheck size={13} /> Verified by {data?.hostLabel || 'Mahalaxmi Enterprise'}
            </small>
          </div>
        </div>

        {loading && <p className="assessment-status">Loading your verified meeting room…</p>}
        {!loading && error && !data && (
          <div className="lobby-state-box is-error">
            <XCircle size={28} />
            <b>Meeting Room Unavailable</b>
            <p>{error}</p>
          </div>
        )}

        {!loading && data && isCancelled && (
          <div className="lobby-state-box is-error">
            <XCircle size={30} />
            <b>This Meeting Has Been Cancelled</b>
            <p>{data.whenLabel || 'Please check your email for any updated invitation from Mahalaxmi Enterprise.'}</p>
          </div>
        )}

        {!loading && data && !isCancelled && (
          <>
            <div className={`lobby-countdown ${isLive ? 'is-live' : isPast ? 'is-past' : ''}`}>
              <Clock3 size={18} />
              <div>
                <b>
                  {isLive
                    ? 'Meeting is live / starting soon — ready to join!'
                    : isPast
                      ? 'Scheduled meeting time has passed'
                      : `Starts in ${formatCountdown(diffMs)}`}
                </b>
                <small>{data.whenLabel} · {data.durationMinutes} minutes</small>
              </div>
            </div>

            {data.agenda && (
              <div className="lobby-agenda">
                <b>Agenda / Notes</b>
                <p>{data.agenda}</p>
              </div>
            )}

            <div className="lobby-cta-group">
              {data.meetLink ? (
                <a href={data.meetLink} target="_blank" rel="noopener noreferrer" className="button primary lobby-join-btn">
                  <Video size={17} /> Join Google Meet Now <ExternalLink size={14} />
                </a>
              ) : (
                <p className="meeting-note">
                  Google Meet video link will be shared separately by your Mahalaxmi Enterprise host.
                </p>
              )}

              <div className="lobby-secondary-actions">
                {data.calendarLink && (
                  <a href={data.calendarLink} target="_blank" rel="noopener noreferrer" className="button secondary small">
                    <CalendarPlus size={14} /> Open Google Calendar
                  </a>
                )}
                {data.docUrl && (
                  <a href={data.docUrl} target="_blank" rel="noopener noreferrer" className="button secondary small">
                    <FileText size={14} /> Reference Doc
                  </a>
                )}
                {data.meetLink && (
                  <button type="button" className="button secondary small" onClick={() => { void copyText(data.meetLink, 'meet'); }}>
                    {copiedKey === 'meet' ? <Check size={13} /> : <Copy size={13} />} {copiedKey === 'meet' ? 'Copied' : 'Copy Meet Link'}
                  </button>
                )}
                <button type="button" className="button secondary small" onClick={() => { void copyText(window.location.href, 'room'); }}>
                  {copiedKey === 'room' ? <Check size={13} /> : <Copy size={13} />} {copiedKey === 'room' ? 'Copied' : 'Copy Room Link'}
                </button>
              </div>
            </div>

            <div className="lobby-checklist">
              <b><Mic size={14} /> Quick Pre-Meeting Checklist</b>
              <ul>
                <li><CheckCircle2 size={14} /> Test your microphone, speaker & camera before joining.</li>
                <li><CheckCircle2 size={14} /> Sit in a quiet, well-lit spot with stable internet.</li>
                <li><CheckCircle2 size={14} /> Keep your quotation, order number, or resume handy.</li>
              </ul>
            </div>

            <p className="lobby-footnote">
              Video calls open securely in Google Meet (Google prevents direct iframe embedding).
              Official link hosted by <strong>Mahalaxmi Enterprise</strong>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
