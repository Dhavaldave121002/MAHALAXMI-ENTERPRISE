import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, ChevronUp, ExternalLink, ListTodo } from 'lucide-react';
import { callErp } from './api';
import { translate, type UiLanguage } from './i18n';
import type { ErpRecord, RecordPage } from './types';

function getTodayStr(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export default function DailyTasksPanel({
  accessToken,
  language,
  canUpdate,
  isAdmin = false,
  onOpenTasks,
}: {
  accessToken: string;
  language: UiLanguage;
  canUpdate: boolean;
  isAdmin?: boolean;
  onOpenTasks: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'DUE' | 'DONE' | 'ALL'>('DUE');
  const [completingId, setCompletingId] = useState('');
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const today = getTodayStr();

  const tasksQuery = useQuery({
    queryKey: ['dashboard-daily-tasks'],
    queryFn: ({ signal }) => callErp<RecordPage>(accessToken, 'listRecords', ['Tasks', { offset: 0, limit: 50 }], signal),
    enabled: open && Boolean(accessToken),
    staleTime: 60_000,
    retry: false,
  });

  const completeMutation = useMutation({
    mutationFn: (id: string) => callErp(accessToken, 'saveRecord', [{
      sheetName: 'Tasks',
      record: { ID: id, Status: 'COMPLETED' },
    }]),
    onMutate: (id) => {
      setError('');
      setCompletingId(id);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard-daily-tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['records', 'Tasks'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-snapshot'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Could not update task.'),
    onSettled: () => setCompletingId(''),
  });

  const allRows: ErpRecord[] = tasksQuery.data?.records || [];
  const isDoneStatus = (s: string) => s === 'COMPLETED' || s === 'DONE' || s === 'CANCELLED';
  const activeTasks = allRows.filter((row) => {
    const status = String(row.Status || 'PENDING').trim().toUpperCase();
    if (isDoneStatus(status)) return false;
    const due = String(row.Due_Date || '').slice(0, 10);
    return !due || due <= today;
  });
  const completedTasks = allRows.filter((row) => isDoneStatus(String(row.Status || '').trim().toUpperCase()));
  const overdueCount = activeTasks.filter((row) => {
    const due = String(row.Due_Date || '').slice(0, 10);
    return Boolean(due && due < today);
  }).length;
  const visibleTasks = filter === 'DUE' ? activeTasks : filter === 'DONE' ? completedTasks : allRows;

  return (
    <section className="assistant-panel" aria-label="Today's Tasks">
      <button
        type="button"
        className="assistant-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="assistant-title">
          <ListTodo size={16} />
          <b>{translate(language, 'Today\'s Tasks')}</b>
          <small>
            {open && tasksQuery.data
              ? `${activeTasks.length} due / pending today`
              : translate(language, 'View today\'s & carried-forward tasks in 1 click')}
          </small>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <div className="assistant-body">
          <div className="meet-hub-actions">
            {isAdmin && (
              <>
                <button type="button" className={`assistant-chip ${filter === 'DUE' ? 'is-active' : ''}`} onClick={() => setFilter('DUE')}>
                  Pending / Due ({activeTasks.length})
                </button>
                <button type="button" className={`assistant-chip is-pass ${filter === 'DONE' ? 'is-active' : ''}`} onClick={() => setFilter('DONE')}>
                  Completed ({completedTasks.length})
                </button>
                <button type="button" className={`assistant-chip ${filter === 'ALL' ? 'is-active' : ''}`} onClick={() => setFilter('ALL')}>
                  All ({allRows.length})
                </button>
                {overdueCount > 0 && (
                  <span className="interview-flag">Overdue/Carried: {overdueCount}</span>
                )}
              </>
            )}
            <button type="button" className="button secondary small" onClick={onOpenTasks}>
              <ExternalLink size={12} /> {translate(language, 'Open Full Tasks')}
            </button>
          </div>
          {error && <p className="dialog-error" role="alert">{error}</p>}
          {tasksQuery.isLoading ? (
            <p className="integration-card">Loading tasks…</p>
          ) : visibleTasks.length > 0 ? (
            <div className="meet-upcoming-list">
              {visibleTasks.slice(0, 15).map((task) => {
                const id = String(task.ID || '');
                const status = String(task.Status || 'PENDING').trim().toUpperCase();
                const done = isDoneStatus(status);
                const due = String(task.Due_Date || '').slice(0, 10);
                const overdue = !done && Boolean(due && due < today);
                const assignee = String(task.Assigned_Employee_ID || '').trim();
                return (
                  <article key={id} className="meet-upcoming-item">
                    <div>
                      <b>{String(task.Task_Title || 'Task')}</b>
                      <small>
                        {due || today}
                        {isAdmin && assignee ? ` · ${assignee}` : ''}
                        {overdue ? ' · Carried/Overdue' : ''}
                        {done ? ` · ${status}` : ''}
                        {task.Priority ? ` · ${String(task.Priority)}` : ''}
                      </small>
                    </div>
                    {canUpdate && !done && id && (
                      <div className="meet-upcoming-links">
                        <button
                          type="button"
                          className="button primary small"
                          disabled={completingId === id}
                          onClick={() => completeMutation.mutate(id)}
                        >
                          <Check size={12} /> {completingId === id ? 'Saving…' : 'Done'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="integration-card">
              {filter === 'DUE' ? 'All tasks for today are completed!' : 'No tasks found in this filter.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
