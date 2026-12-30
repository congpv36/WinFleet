import { useMemo, useState } from 'react';
import { CalendarClock, History, RotateCcw, Search } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { JobStatusBadge } from '../components/status.jsx';
import { Button, Card, ConfirmDialog, EmptyState, Input, Select, SkeletonRows, useToast } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { cx } from '../lib/cx.js';
import { FINAL_STATUSES } from '../lib/labels.js';
import { resultSummary } from '../lib/tasks.js';

const FILTERS = [
  { key: 'all', label: 'jobs.fAll', match: () => true },
  { key: 'active', label: 'jobs.fActive', match: (j) => ['queued', 'sent', 'running'].includes(j.status) },
  { key: 'ok', label: 'jobs.fOk', match: (j) => j.status === 'ok' },
  { key: 'problem', label: 'jobs.fProblem', match: (j) => j.status === 'fail' || j.status === 'needs_human' },
  { key: 'expired', label: 'jobs.fExpired', match: (j) => j.status === 'expired' },
];
const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';

export function JobsPage({ state, route, navigate, openJob, refresh }) {
  const { t, fmt, taskTitle, errMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [agentId, setAgentId] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [clearing, setClearing] = useState(false);
  const status = FILTERS.some((f) => f.key === route.query.status) ? route.query.status : 'all';
  const batch = route.query.batch ?? '';
  const setQuery = (patch) => {
    const next = { ...route.query, ...patch };
    for (const k of Object.keys(next)) if (!next[k] || next[k] === 'all') delete next[k];
    navigate('/jobs', next);
  };

  const jobs = state?.jobs ?? [];
  const names = useMemo(() => new Map((state?.agents ?? []).map((a) => [a.id, a.name])), [state]);
  const batches = useMemo(() => {
    const m = new Map();
    for (const j of jobs) if (j.batchId && !m.has(j.batchId)) m.set(j.batchId, j.batchName ?? j.batchId.slice(0, 8));
    return [...m];
  }, [jobs]);

  const title = (j) => taskTitle(j.type, state?.tasks[j.type]?.title);
  const filter = FILTERS.find((f) => f.key === status);
  const needle = q.trim().toLowerCase();
  const rows = jobs.filter((j) => {
    if (!filter.match(j)) return false;
    if (agentId && j.agentId !== agentId) return false;
    if (batch && j.batchId !== batch) return false;
    if (!needle) return true;
    const hay = [title(j), j.type, names.get(j.agentId), j.batchName, resultSummary(j, t, fmt), j.id].join(' ').toLowerCase();
    return hay.includes(needle);
  });
  const finished = jobs.filter((j) => FINAL_STATUSES.includes(j.status)).length;

  async function clear() {
    setClearing(true);
    try {
      const r = await api('/api/jobs/clear', { method: 'POST', body: {} });
      toast.success(t('jobs.cleared', { n: r.deleted }));
      refresh();
    } catch (e) {
      toast.error(t('jobs.clearFail'), { description: errMsg(e) });
    } finally {
      setClearing(false);
      setConfirm(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('jobs.title')}
        description={t('jobs.desc')}
        actions={
          can('jobs.clear') && (
            <Button icon={RotateCcw} onClick={() => setConfirm(true)} disabled={!finished}>
              {t('jobs.refresh')}
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t('jobs.filterStatus')}>
            {FILTERS.map((f) => {
              const n = jobs.filter(f.match).length;
              const on = status === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setQuery({ status: f.key })}
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 transition',
                    on
                      ? 'bg-indigo-600 text-white ring-indigo-600'
                      : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800',
                  )}
                >
                  {t(f.label)}
                  <span className={cx('tabular-nums', on ? 'text-indigo-100' : 'text-slate-400')}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <Input className="pl-9" placeholder={t('jobs.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('jobs.searchLabel')} />
            </div>
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label={t('jobs.filterAgent')}>
              <option value="">{t('jobs.allAgents')}</option>
              {(state?.agents ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
            <Select value={batch} onChange={(e) => setQuery({ batch: e.target.value })} aria-label={t('jobs.filterBatch')}>
              <option value="">{t('jobs.allBatches')}</option>
              {batches.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {!state ? (
          <SkeletonRows rows={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={History}
            title={t(jobs.length ? 'jobs.noMatch' : 'jobs.empty')}
            description={t(jobs.length ? 'jobs.noMatchDesc' : 'jobs.emptyDesc')}
            action={!jobs.length && can('jobs.dispatch') && <Button onClick={() => navigate('/dispatch')}>{t('jobs.goDispatch')}</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={TH}>{t('jobs.colCreated')}</th>
                  <th className={TH}>{t('jobs.colTask')}</th>
                  <th className={TH}>{t('jobs.colAgent')}</th>
                  <th className={TH}>{t('jobs.colBatch')}</th>
                  <th className={TH}>{t('jobs.colStatus')}</th>
                  <th className={TH}>{t('jobs.colDuration')}</th>
                  <th className={TH}>{t('jobs.colResult')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((j) => (
                  <tr
                    key={j.id}
                    tabIndex={0}
                    onClick={() => openJob(j.id)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openJob(j.id))}
                    className="cursor-pointer transition-colors hover:bg-slate-50 focus-visible:bg-indigo-50/60 dark:hover:bg-slate-800/40 dark:focus-visible:bg-indigo-500/10"
                    aria-label={t('jobs.view', { task: title(j) })}
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">{fmt.time(j.createdAt)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{title(j)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">{names.get(j.agentId) ?? j.agentId.slice(0, 8)}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1.5">
                        {j.scheduleId && <CalendarClock className="size-3.5 shrink-0 text-indigo-500" role="img" aria-label={t('schedule.fromSchedule')} />}
                        {j.batchName ?? '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <JobStatusBadge status={j.status} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">
                      {j.finishedAt && j.startedAt ? fmt.duration(j.finishedAt - j.startedAt) : '—'}
                    </td>
                    <td className={cx('max-w-xs truncate px-4 py-3', j.error ? 'text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400')}>
                      {resultSummary(j, t, fmt) ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={confirm}
        danger
        title={t('jobs.clearTitle')}
        message={t('jobs.clearMsg', { n: finished })}
        confirmLabel={t('jobs.clearConfirm')}
        loading={clearing}
        onConfirm={clear}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}
