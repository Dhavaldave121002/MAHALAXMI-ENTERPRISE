import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, X } from 'lucide-react';
import { callErp } from './api';
import { translate, type UiLanguage } from './i18n';
import type { ErpRecord, RecordPage } from './types';

function parseFollowupTimestamp(value: unknown): number | null {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDueTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toISOString().slice(0, 16).replace('T', ' ');
  }
}

export default function LeadFollowupNotifier({
  accessToken,
  cacheScope,
  language,
  canCheckLeads = true,
  canCheckCustomers = false,
  onOpenModule,
}: {
  accessToken: string;
  cacheScope: string;
  language: UiLanguage;
  canCheckLeads?: boolean;
  canCheckCustomers?: boolean;
  onOpenModule: (moduleName: string, searchText?: string) => void;
}) {
  const storageKey = `mahalaxmi_dismissed_followups:${cacheScope}`;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  });
  const [notifPermission, setNotifPermission] = useState<string>(() => (
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  ));
  const notifiedKeysRef = useRef<Set<string>>(new Set());

  const leadsQuery = useQuery({
    queryKey: ['lead-followup-reminders', 'Leads', cacheScope],
    queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', ['Leads', { offset: 0, limit: 200 }], signal),
    enabled: Boolean(accessToken) && canCheckLeads,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const customersQuery = useQuery({
    queryKey: ['lead-followup-reminders', 'Customers', cacheScope],
    queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', ['Customers', { offset: 0, limit: 200 }], signal),
    enabled: Boolean(accessToken) && canCheckCustomers,
    staleTime: 2 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const dueItems = useMemo(() => {
    const dismissedSet = new Set(dismissed);
    const items: Array<{ key: string; module: string; label: string; name: string; phone: string; note: string; dueMs: number }> = [];

    const collect = (records: ErpRecord[], moduleName: 'Leads' | 'Customers') => {
      records.forEach((rec) => {
        const status = String(moduleName === 'Leads' ? rec.Status : rec.Customer_Status || '').trim().toUpperCase();
        if (moduleName === 'Leads' && (status === 'WON' || status === 'LOST')) return;
        if (moduleName === 'Customers' && status === 'INACTIVE') return;
        const dueMs = parseFollowupTimestamp(rec.Next_Followup_At);
        if (!dueMs || dueMs > nowMs) return;
        const key = `${moduleName}:${String(rec.ID || '')}:${String(rec.Next_Followup_At || '')}`;
        if (dismissedSet.has(key)) return;
        items.push({
          key,
          module: moduleName,
          label: moduleName === 'Leads' ? 'Lead' : 'Customer',
          name: String((moduleName === 'Leads' ? rec.Lead_Name : rec.Customer_Name) || moduleName),
          phone: String(rec.Phone || ''),
          note: String(rec.Followup_Notes || ''),
          dueMs,
        });
      });
    };

    if (canCheckLeads) collect(leadsQuery.data?.records || [], 'Leads');
    if (canCheckCustomers) collect(customersQuery.data?.records || [], 'Customers');
    return items.sort((a, b) => a.dueMs - b.dueMs);
  }, [canCheckCustomers, canCheckLeads, customersQuery.data, dismissed, leadsQuery.data, nowMs]);

  useEffect(() => {
    if (notifPermission !== 'granted' || typeof Notification === 'undefined') return;
    dueItems.forEach((item) => {
      if (notifiedKeysRef.current.has(item.key)) return;
      notifiedKeysRef.current.add(item.key);
      try {
        new Notification(`${item.label} follow-up due: ${item.name}`, {
          body: `${item.phone ? `${item.phone} · ` : ''}${formatDueTime(item.dueMs)}${item.note ? ` — ${item.note}` : ''}`,
          tag: item.key,
        });
      } catch {
        // Ignore browser notification errors safely.
      }
    });
  }, [dueItems, notifPermission]);

  function dismissItem(key: string) {
    setDismissed((current) => {
      const next = [...current.filter((item) => item !== key), key].slice(-100);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  async function enableBrowserNotifications() {
    if (typeof Notification === 'undefined') return;
    try {
      const permission = await Notification.requestPermission();
      setNotifPermission(permission);
    } catch {
      // Ignore permission request errors safely.
    }
  }

  if (!dueItems.length) return null;
  const top = dueItems[0];

  return (
    <div className="setup-notice" role="alert" style={{ marginBottom: 12, justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <Bell size={17} aria-hidden="true" />
        <span>
          <b>{translate(language, 'Follow-up due now')} ({top.label}): {top.name}</b>
          {top.phone ? ` · ${top.phone}` : ''}
          {` (${formatDueTime(top.dueMs)})`}
          {top.note ? ` — ${top.note}` : ''}
          {dueItems.length > 1 ? ` (+${dueItems.length - 1} more)` : ''}
        </span>
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {notifPermission === 'default' && (
          <button type="button" className="button secondary compact" onClick={() => { void enableBrowserNotifications(); }}>
            {translate(language, 'Enable alerts')}
          </button>
        )}
        <button type="button" className="button primary compact" onClick={() => onOpenModule(top.module, top.name)}>
          {translate(language, `Open ${top.label}`)}
        </button>
        <button type="button" className="icon-button" aria-label={translate(language, 'Dismiss reminder')} onClick={() => dismissItem(top.key)}>
          <X size={14} />
        </button>
      </span>
    </div>
  );
}
