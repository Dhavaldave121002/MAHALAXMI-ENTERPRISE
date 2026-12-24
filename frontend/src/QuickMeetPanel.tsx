import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Users,
  Video,
  X,
} from 'lucide-react';
import { callErp } from './api';
import { translate, type UiLanguage } from './i18n';

export type ScheduleMeetingResult = {
  booked: boolean;
  eventId: string;
  title: string;
  startAt: string;
  whenLabel: string;
  durationMinutes: number;
  attendees: string[];
  meetLink: string;
  lobbyUrl?: string;
  calendarLink: string;
  emailSent: boolean;
  remainingDailyQuota: number | null;
  mode: string;
  meetNote: string;
  followupUpdated: boolean;
};

type MeetingContact = {
  name: string;
  email: string;
  label: string;
};

type UpcomingMeeting = {
  id: string;
  title: string;
  startAt: string;
  whenLabel: string;
  meetLink: string;
  calendarLink: string;
  attendeeCount: number;
};

export function defaultNextMeetingSlot(offsetMinutes = 60): string {
  const date = new Date(Date.now() + offsetMinutes * 60_000);
  const minutes = date.getMinutes();
  const rounded = minutes <= 15 ? 15 : minutes <= 30 ? 30 : minutes <= 45 ? 45 : 60;
  if (rounded === 60) {
    date.setHours(date.getHours() + 1, 0, 0, 0);
  } else {
    date.setMinutes(rounded, 0, 0);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function MeetingScheduleModal({
  language,
  moduleName,
  recordId = '',
  initialTitle,
  initialAttendees = '',
  initialDescription = '',
  initialDuration = '30',
  accessToken,
  onClose,
  onBooked,
}: {
  language: UiLanguage;
  moduleName: string;
  recordId?: string;
  initialTitle: string;
  initialAttendees?: string;
  initialDescription?: string;
  initialDuration?: string;
  accessToken: string;
  onClose: () => void;
  onBooked: (message: string, updatedFollowup: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const isFollowupModule = Boolean(recordId) && (moduleName === 'Leads' || moduleName === 'Customers');
  const [title, setTitle] = useState(initialTitle);
  const [attendees, setAttendees] = useState(initialAttendees);
  const [startAt, setStartAt] = useState(() => defaultNextMeetingSlot(60));
  const [durationMinutes, setDurationMinutes] = useState(initialDuration);
  const [description, setDescription] = useState(initialDescription);
  const [createMeetLink, setCreateMeetLink] = useState(true);
  const [sendConfirmationEmail, setSendConfirmationEmail] = useState(true);
  const [updateFollowup, setUpdateFollowup] = useState(isFollowupModule);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [bookedResult, setBookedResult] = useState<ScheduleMeetingResult | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const contactsQuery = useQuery({
    queryKey: ['meeting-contacts'],
    queryFn: ({ signal }) => callErp<{ contacts: MeetingContact[] }>(accessToken, 'getMeetingContactOptions', [], signal),
    staleTime: 120_000,
    retry: false,
  });

  const selectedEmails = useMemo(() => new Set(
    attendees
      .split(/[,;\n]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  ), [attendees]);

  function toggleTeamEmail(email: string) {
    const normalized = email.trim().toLowerCase();
    const list = attendees
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const exists = list.some((item) => item.toLowerCase() === normalized);
    const next = exists
      ? list.filter((item) => item.toLowerCase() !== normalized)
      : [...list, normalized];
    setAttendees(next.join(', '));
  }

  const bookMutation = useMutation({
    mutationFn: () => callErp<ScheduleMeetingResult>(accessToken, 'scheduleErpMeeting', [{
      moduleName,
      recordId,
      title: title.trim(),
      attendees: attendees.trim(),
      startAt,
      durationMinutes: Number(durationMinutes) || 30,
      description: description.trim(),
      createMeetLink,
      sendConfirmationEmail,
      updateFollowup: isFollowupModule && updateFollowup,
      appOrigin: window.location.origin,
    }]),
    onSuccess: (result) => {
      setBookedResult(result);
      void queryClient.invalidateQueries({ queryKey: ['upcoming-meetings'] });
      onBooked(
        `Meeting booked for ${result.whenLabel}${result.meetLink ? ' with Google Meet link' : ''}${result.emailSent ? ' & confirmation email sent' : ''}.`,
        result.followupUpdated,
      );
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Meeting could not be scheduled.'),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!attendees.trim()) {
      setError('Enter or tap at least one attendee email address.');
      return;
    }
    if (!startAt) {
      setError('Choose a valid meeting date and time.');
      return;
    }
    setError('');
    bookMutation.mutate();
  }

  async function copyText(text: string, key: 'meet' | 'lobby') {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      void key;
    } catch { /* ignore clipboard errors */ }
  }

  const teamContacts = contactsQuery.data?.contacts || [];
  const modalTitle = bookedResult
    ? translate(language, 'Meeting Confirmed')
    : `${translate(language, 'Book Google Meet')} · ${translate(language, moduleName.replace(/_/g, ' '))}`;

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal wide" role="dialog" aria-modal="true" aria-label={modalTitle}>
        <header className="modal-head">
          <div>
            <h2>{modalTitle}</h2>
            <p>{translate(language, 'Server validation and role permissions apply to this operation.')}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={translate(language, 'Close dialog')}>
            <X size={16} />
          </button>
        </header>
        <div className="modal-body">
          {bookedResult ? (
            <div className="meeting-confirmed-card">
              <div className="meeting-confirmed-head">
                <Check size={18} />
                <div>
                  <b>{bookedResult.title}</b>
                  <small>{bookedResult.whenLabel} · {bookedResult.durationMinutes} min</small>
                </div>
              </div>
              <div className="meeting-confirmed-meta">
                <span><b>{translate(language, 'Guests')}:</b> {bookedResult.attendees.join(', ')}</span>
                <span>
                  <b>{translate(language, 'Email Invite')}:</b>{' '}
                  {bookedResult.emailSent
                    ? translate(language, 'Branded confirmation email & Calendar invite sent')
                    : translate(language, 'Google Calendar invite sent')}
                </span>
                {bookedResult.followupUpdated && (
                  <span><b>{translate(language, 'Follow-up')}:</b> {translate(language, 'Automatically updated on this record')}</span>
                )}
              </div>
              {bookedResult.lobbyUrl && (
                <div className="meeting-link-box">
                  <CalendarPlus size={15} />
                  <a href={bookedResult.lobbyUrl} target="_blank" rel="noopener noreferrer">{bookedResult.lobbyUrl}</a>
                  <button type="button" className="button secondary small" onClick={() => { void copyText(bookedResult.lobbyUrl || '', 'lobby'); }}>
                    <Copy size={13} /> {copied ? translate(language, 'Copied') : 'Copy Room'}
                  </button>
                </div>
              )}
              {bookedResult.meetLink && (
                <div className="meeting-link-box">
                  <Video size={15} />
                  <a href={bookedResult.meetLink} target="_blank" rel="noopener noreferrer">{bookedResult.meetLink}</a>
                  <button type="button" className="button secondary small" onClick={() => { void copyText(bookedResult.meetLink, 'meet'); }}>
                    <Copy size={13} /> {copied ? translate(language, 'Copied') : translate(language, 'Copy')}
                  </button>
                </div>
              )}
              {bookedResult.meetNote && <p className="meeting-note">{bookedResult.meetNote}</p>}
              <div className="modal-actions">
                {bookedResult.lobbyUrl && (
                  <a href={bookedResult.lobbyUrl} target="_blank" rel="noopener noreferrer" className="button primary">
                    <Video size={14} /> Open Branded Room
                  </a>
                )}
                {bookedResult.calendarLink && (
                  <a href={bookedResult.calendarLink} target="_blank" rel="noopener noreferrer" className="button secondary">
                    <CalendarPlus size={14} /> {translate(language, 'Open Calendar')}
                  </a>
                )}
                {bookedResult.meetLink && (
                  <a href={bookedResult.meetLink} target="_blank" rel="noopener noreferrer" className={`button ${bookedResult.lobbyUrl ? 'secondary' : 'primary'}`}>
                    <ExternalLink size={14} /> {translate(language, 'Join Google Meet')}
                  </a>
                )}
                <button type="button" className="button secondary" onClick={onClose}>{translate(language, 'Done')}</button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className="form-grid">
                <div className="field full">
                  <label className="required" htmlFor="erp-meet-title">{translate(language, 'Meeting Title')}</label>
                  <input id="erp-meet-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />
                </div>
                <div className="field full">
                  <label className="required" htmlFor="erp-meet-attendees">{translate(language, 'Guest Email(s)')}</label>
                  <input id="erp-meet-attendees" type="text" value={attendees} onChange={(e) => setAttendees(e.target.value)} required placeholder="customer@example.com, team@example.com" />
                  {teamContacts.length > 0 && (
                    <div className="meeting-contact-chips" aria-label="Quick add team members">
                      <span className="meeting-chip-label"><Users size={12} /> {translate(language, 'Quick add team')}:</span>
                      {teamContacts.slice(0, 12).map((contact) => {
                        const active = selectedEmails.has(contact.email.toLowerCase());
                        return (
                          <button
                            key={contact.email}
                            type="button"
                            className={`assistant-chip ${active ? 'is-active' : ''}`}
                            onClick={() => toggleTeamEmail(contact.email)}
                            title={contact.email}
                          >
                            {active ? '✓ ' : '+ '}{contact.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="field">
                  <label className="required" htmlFor="erp-meet-start">{translate(language, 'Date & Time')}</label>
                  <input id="erp-meet-start" type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} required />
                </div>
                <div className="field">
                  <label htmlFor="erp-meet-duration">{translate(language, 'Duration')}</label>
                  <select id="erp-meet-duration" value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)}>
                    <option value="15">15 min</option>
                    <option value="30">30 min</option>
                    <option value="45">45 min</option>
                    <option value="60">60 min</option>
                    <option value="90">90 min</option>
                  </select>
                </div>
                <div className="field full">
                  <label htmlFor="erp-meet-desc">{translate(language, 'Agenda / Notes')}</label>
                  <textarea id="erp-meet-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Topics to discuss, product codes, pricing..." />
                </div>
                <div className="field full meeting-options">
                  <label className="meeting-checkbox">
                    <input type="checkbox" checked={createMeetLink} onChange={(e) => setCreateMeetLink(e.target.checked)} />
                    <span>{translate(language, 'Generate Google Meet video link automatically')}</span>
                  </label>
                  <label className="meeting-checkbox">
                    <input type="checkbox" checked={sendConfirmationEmail} onChange={(e) => setSendConfirmationEmail(e.target.checked)} />
                    <span>{translate(language, 'Send professional confirmation email to customer')}</span>
                  </label>
                  {isFollowupModule && (
                    <label className="meeting-checkbox">
                      <input type="checkbox" checked={updateFollowup} onChange={(e) => setUpdateFollowup(e.target.checked)} />
                      <span>{translate(language, 'Also update Next Follow-up reminder on this record')}</span>
                    </label>
                  )}
                </div>
                {error && <p className="dialog-error full" role="alert">{error}</p>}
              </div>
              <div className="modal-actions">
                <button type="button" className="button secondary" onClick={onClose} disabled={bookMutation.isPending}>{translate(language, 'Cancel')}</button>
                <button type="submit" className="button primary" disabled={bookMutation.isPending}>
                  <CalendarPlus size={14} /> {bookMutation.isPending ? translate(language, 'Booking…') : translate(language, 'Book Meet & Send Invite')}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

const MEET_PRESETS = [
  { label: 'Team Sync (30m)', title: 'Mahalaxmi Team Sync', duration: '30', agenda: 'Daily targets, pending orders, and production updates.' },
  { label: 'Quick Call (15m)', title: 'Quick Discussion Call', duration: '15', agenda: 'Quick status check and next steps.' },
  { label: 'Client Demo (45m)', title: 'Mahalaxmi Product & Order Meeting', duration: '45', agenda: 'Product samples, MOQ, pricing, and delivery timeline.' },
];

export default function QuickMeetPanel({
  accessToken,
  language,
  role,
}: {
  accessToken: string;
  language: UiLanguage;
  role: string;
}) {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<{ title: string; duration: string; agenda: string } | null>(null);
  const [banner, setBanner] = useState('');
  const [actionError, setActionError] = useState('');
  const [cancellingId, setCancellingId] = useState('');
  const queryClient = useQueryClient();

  const normalizedRole = role.toUpperCase().replace(/[\s-]+/g, '_');
  const canUse = normalizedRole === 'ADMIN'
    || normalizedRole === 'SUPERVISOR'
    || normalizedRole.startsWith('SALES')
    || normalizedRole.startsWith('ACCOUNT')
    || normalizedRole.startsWith('STORE');

  const upcomingQuery = useQuery({
    queryKey: ['upcoming-meetings'],
    queryFn: ({ signal }) => callErp<{ meetings: UpcomingMeeting[]; mode: string }>(accessToken, 'listUpcomingErpMeetings', [5], signal),
    enabled: open && canUse && Boolean(accessToken),
    staleTime: 60_000,
    retry: false,
  });

  const cancelMutation = useMutation({
    mutationFn: (eventId: string) => callErp<{ cancelled: boolean; title: string }>(
      accessToken,
      normalizedRole === 'ADMIN' ? 'deleteErpMeetingRecord' : 'cancelErpMeeting',
      [eventId],
    ),
    onMutate: (eventId) => {
      setActionError('');
      setBanner('');
      setCancellingId(eventId);
    },
    onSuccess: (res) => {
      setBanner(
        normalizedRole === 'ADMIN'
          ? 'Meeting deleted from Calendar & ERP.'
          : `Cancelled meeting: ${res.title || 'Scheduled Meeting'}. Calendar update sent to attendees.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['upcoming-meetings'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Meeting could not be cancelled.'),
    onSettled: () => setCancellingId(''),
  });

  if (!canUse) return null;
  const meetings = upcomingQuery.data?.meetings || [];
  const needsCalendarV3 = upcomingQuery.data?.mode === 'CALENDAR_APP';

  return (
    <section className="assistant-panel meet-hub-panel" aria-label="Google Meet & Calendar Hub">
      <button
        type="button"
        className="assistant-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="assistant-title">
          <Video size={16} />
          <b>{translate(language, 'Google Meet & Calendar')}</b>
          <small>
            {meetings.length > 0
              ? `${meetings.length} upcoming meeting${meetings.length > 1 ? 's' : ''}`
              : translate(language, 'Schedule team or customer calls with branded Meet room')}
          </small>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <div className="assistant-body">
          <div className="meet-hub-actions">
            <button
              type="button"
              className="button primary small"
              onClick={() => { setBanner(''); setPreset(MEET_PRESETS[0]); }}
            >
              <CalendarPlus size={13} /> {translate(language, 'Book Meet')}
            </button>
            {MEET_PRESETS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="assistant-chip"
                onClick={() => { setBanner(''); setPreset(item); }}
              >
                + {translate(language, item.label)}
              </button>
            ))}
          </div>

          {banner && <p className="meet-hub-banner" role="status">{banner}</p>}
          {actionError && <p className="dialog-error" role="alert">{actionError}</p>}
          {needsCalendarV3 && (
            <p className="meeting-note">
              Calendar sync active! Enable <strong>Google Calendar API (v3)</strong> in Apps Script → Services (+) for automatic Google Meet links.
            </p>
          )}

          {upcomingQuery.isError && (
            <p className="dialog-error" role="alert">
              {upcomingQuery.error instanceof Error ? upcomingQuery.error.message : 'Upcoming meetings could not be loaded.'}
            </p>
          )}
          {upcomingQuery.isLoading ? (
            <p className="integration-card">Loading upcoming meetings…</p>
          ) : meetings.length > 0 ? (
            <div className="meet-upcoming-list">
              {meetings.map((ev) => (
                <article key={ev.id || `${ev.title}-${ev.startAt}`} className="meet-upcoming-item">
                  <div>
                    <b>{ev.title}</b>
                    <small>{ev.whenLabel}{ev.attendeeCount > 0 ? ` · ${ev.attendeeCount} guest${ev.attendeeCount > 1 ? 's' : ''}` : ''}</small>
                  </div>
                  <div className="meet-upcoming-links">
                    {ev.calendarLink && (
                      <a href={ev.calendarLink} target="_blank" rel="noopener noreferrer" className="button secondary small">
                        {translate(language, 'Calendar')}
                      </a>
                    )}
                    {ev.meetLink && (
                      <a href={ev.meetLink} target="_blank" rel="noopener noreferrer" className="button primary small">
                        <ExternalLink size={12} /> {translate(language, 'Join')}
                      </a>
                    )}
                    {ev.id && (
                      <button
                        type="button"
                        className="button secondary small"
                        disabled={cancellingId === ev.id}
                        title={translate(language, 'Cancel meeting')}
                        onClick={() => {
                          if (window.confirm(`Cancel meeting "${ev.title}" and notify guests?`)) {
                            cancelMutation.mutate(ev.id);
                          }
                        }}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="integration-card">No upcoming meetings in the next 14 days.</p>
          )}
        </div>
      )}

      {preset && (
        <MeetingScheduleModal
          language={language}
          moduleName="Team"
          initialTitle={preset.title}
          initialDuration={preset.duration}
          initialDescription={preset.agenda}
          accessToken={accessToken}
          onClose={() => setPreset(null)}
          onBooked={(msg) => setBanner(msg)}
        />
      )}
    </section>
  );
}
