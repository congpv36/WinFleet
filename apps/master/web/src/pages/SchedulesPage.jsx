import { useState } from 'react';
import { CalendarClock, Pause, Pencil, Play, Plus, Trash2, Zap } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { JobStatusBadge } from '../components/status.jsx';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Menu, SkeletonRows, useToast } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { personName } from '../lib/labels.js';
import { ruleText, scheduleStatus, wallClock, zoneLabel } from '../lib/schedule.js';

const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';

export function SchedulesPage({ state, navigate, refresh, editSchedule, newSchedule }) {
  const { t, fmt, taskTitle, errMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const zone = state?.clock?.timeZone;
  const clock = wallClock(state);
  const schedules = state?.schedules ?? [];
  const names = new Map((state?.agents ?? []).map((a) => [a.id, a.name]));
  const reasonText = (code) => (code ? t(`schedule.reason.${code}`) : '');

  async function act(s, action) {
    setBusy(true);
    try {
      const r = await api(`/api/schedules/${s.id}${action === 'delete' ? '' : `/${action}`}`, action === 'delete' ? { method: 'DELETE' } : { method: 'POST', body: {} });
      toast.success(t(`schedule.did_${action}`, { name: s.name }), action === 'run' ? { action: { label: t('dispatch.viewHistory'), onClick: () => navigate('/jobs', { batch: r.batchId }) } } : undefined);
    } catch (e) {
      toast.error(t('schedule.actionFail'), { description: errMsg(e) });
    } finally {
      setBusy(false);
      setConfirm(null);
      refresh();
    }
  }

  const menu = (s) => {
    const st = scheduleStatus(s).key;
    return [
      { icon: Zap, label: t('schedule.runNow'), hint: t('schedule.runNowHint'), onSelect: () => setConfirm({ s, action: 'run' }) },
      { icon: Pencil, label: t('schedule.edit'), onSelect: () => editSchedule(s) },
      ...(s.enabled ? [{ icon: Pause, label: t('schedule.pause'), onSelect: () => act(s, 'pause') }] : []),
      ...(st === 'paused' ? [{ icon: Play, label: t('schedule.resume'), onSelect: () => act(s, 'resume') }] : []),
      { separator: true },
      { icon: Trash2, label: t('schedule.delete'), danger: true, onSelect: () => setConfirm({ s, action: 'delete' }) },
    ];
  };

  return (
    <>
      <PageHeader
        title={t('schedule.title')}
        description={state ? `${t('schedule.desc')} ${t('schedule.clockNow', { time: clock.time, zone: zoneLabel(state) })}` : t('schedule.desc')}
        actions={
          can('plans.manage') && (
            <Button variant="primary" icon={Plus} onClick={newSchedule}>
              {t('schedule.new')}
            </Button>
          )
        }
      />
      <Card>
        {!state ? (
          <SkeletonRows rows={4} />
        ) : schedules.length === 0 ? (
          <EmptyState icon={CalendarClock} title={t('schedule.empty')} description={t('schedule.emptyDesc')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={TH}>{t('schedule.colName')}</th>
                  <th className={TH}>{t('schedule.colAgent')}</th>
                  <th className={TH}>{t('schedule.colNext')}</th>
                  <th className={TH}>{t('schedule.colStatus')}</th>
                  <th className={TH}>{t('schedule.colLast')}</th>
                  <th className={TH}>
                    <span className="sr-only">{t('agents.colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {schedules.map((s) => {
                  const st = scheduleStatus(s);
                  const why = s.waiting ? reasonText(s.waitingFor) : st.key === 'stopped' ? reasonText(s.pauseReason) : '';
                  return (
                    <tr key={s.id}>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{s.name}</p>
                        <p className="max-w-xs text-xs text-slate-500 dark:text-slate-400">{s.steps.map((x) => taskTitle(x.type, state.tasks[x.type]?.title)).join(', ')}</p>
                        {s.createdBy && <p className="text-xs text-slate-400">{t('schedule.by', { name: personName(s.createdBy) })}</p>}
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap text-slate-700 dark:text-slate-300">{names.get(s.agentId) ?? s.agentId.slice(0, 8)}</td>
                      <td className="px-4 py-3 align-top whitespace-nowrap">
                        <p className="text-slate-700 tabular-nums dark:text-slate-300">{s.nextRunAt ? fmt.zoneTime(s.nextRunAt, zone) : '—'}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{ruleText(s.rule, t)}</p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge tone={st.tone} dot live={st.live}>
                          {t(`schedule.st_${st.key}`)}
                        </Badge>
                        {why && <p className="mt-1 max-w-48 text-xs text-slate-500 dark:text-slate-400">{why}</p>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {!s.last ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <>
                            <p className="text-xs whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400">{fmt.zoneTime(s.last.dueAt, zone)}</p>
                            {s.last.state === 'missed' ? (
                              <div className="mt-1">
                                <Badge tone="red">{t('schedule.missed')}</Badge>
                                <p className="mt-1 max-w-48 text-xs text-slate-500 dark:text-slate-400">{reasonText(s.last.reason)}</p>
                              </div>
                            ) : Object.keys(s.last.jobs).length ? (
                              <button type="button" className="mt-1 flex flex-wrap gap-1" title={t('dispatch.viewHistory')} onClick={() => navigate('/jobs', { batch: s.last.batchId })}>
                                {Object.entries(s.last.jobs).map(([k, n]) => (
                                  <span key={k} className="inline-flex items-center gap-1 text-xs text-slate-500">
                                    <JobStatusBadge status={k} />
                                    {n > 1 && `×${n}`}
                                  </span>
                                ))}
                              </button>
                            ) : (
                              <p className="text-xs text-slate-500 dark:text-slate-400">{t('schedule.cleared')}</p>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex justify-end">
                          {can('plans.manage') && <Menu label={t('schedule.actions', { name: s.name })} items={menu(s)} />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.action === 'delete'}
        loading={busy}
        title={t(confirm?.action === 'run' ? 'schedule.runTitle' : 'schedule.deleteTitle')}
        message={confirm ? t(confirm.action === 'run' ? 'schedule.runMsg' : 'schedule.deleteMsg', { name: confirm.s.name, agent: names.get(confirm.s.agentId) ?? '' }) : ''}
        confirmLabel={t(confirm?.action === 'run' ? 'schedule.runNow' : 'schedule.delete')}
        onConfirm={() => act(confirm.s, confirm.action)}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
