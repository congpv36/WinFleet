import { Activity, AlertTriangle, ArrowRight, CalendarClock, CircleCheck, History, PlayCircle, Server, Send } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { AgentStatusBadge, JobStatusBadge } from '../components/status.jsx';
import { HealthBadge, HealthDialog, needsCheck, useHealthDialog } from '../components/health.jsx';
import { Badge, Button, Card, CardHeader, EmptyState, SkeletonRows, StatCard } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { ACTIVE_STATUSES } from '../lib/labels.js';
import { resultSummary } from '../lib/tasks.js';
import { ruleText, scheduleNeedsCheck, scheduleStatus } from '../lib/schedule.js';

export function OverviewPage({ state, navigate, openJob }) {
  const { t, fmt, taskTitle } = useI18n();
  const { can } = useAuth();
  const agents = state?.agents ?? [];
  const jobs = state?.jobs ?? [];
  const live = agents.filter((a) => !a.revoked);
  const online = live.filter((a) => a.online).length;
  const idle = live.filter((a) => a.idle).length;
  const active = jobs.filter((j) => ACTIVE_STATUSES.includes(j.status)).length;
  const problems = jobs.filter((j) => j.status === 'fail' || j.status === 'needs_human').length;
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const sick = live.filter((a) => needsCheck(a, state?.serverTime)).length;
  const schedules = state?.schedules ?? [];
  const activeSchedules = schedules.filter((s) => s.enabled).length;
  const shownSchedules = [...schedules.filter((s) => s.enabled || scheduleNeedsCheck(s)), ...schedules.filter((s) => !s.enabled && !scheduleNeedsCheck(s))].slice(0, 5);
  const badSchedules = (state?.schedules ?? []).filter(scheduleNeedsCheck);
  const healthDlg = useHealthDialog();

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        description={t('overview.desc')}
        actions={
          can('jobs.dispatch') && (
            <Button variant="primary" icon={Send} onClick={() => navigate('/dispatch')}>
              {t('overview.dispatch')}
            </Button>
          )
        }
      />
      {badSchedules.length > 0 && (
        <button
          type="button"
          onClick={() => navigate('/schedules')}
          className="mb-4 flex w-full items-center gap-3 rounded-xl bg-rose-50 px-4 py-3 text-left text-sm text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/20"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span>{t('schedule.alert', { n: badSchedules.length, list: badSchedules.map((s) => s.name).join(', ') })}</span>
        </button>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <StatCard icon={Server} label={t('overview.online')} value={state ? `${online}/${live.length}` : '—'} hint={t('overview.onlineHint')} onClick={() => navigate('/agents')} />
        <StatCard icon={CircleCheck} tone="green" label={t('overview.idle')} value={state ? idle : '—'} hint={t('overview.idleHint')} onClick={() => navigate(can('jobs.dispatch') ? '/dispatch' : '/agents')} />
        <StatCard icon={PlayCircle} tone="amber" label={t('overview.active')} value={state ? active : '—'} hint={t('overview.activeHint')} onClick={() => navigate('/jobs', { status: 'active' })} />
        <StatCard icon={AlertTriangle} tone="red" label={t('overview.problems')} value={state ? problems : '—'} hint={t('overview.problemsHint')} onClick={() => navigate('/jobs', { status: 'problem' })} />
        <StatCard icon={Activity} tone={sick ? 'red' : 'green'} label={t('overview.needCheck')} value={state ? sick : '—'} hint={t('overview.needCheckHint')} onClick={() => navigate('/agents')} />
      </div>

      <Card className="mt-6">
        <CardHeader
          title={t('overview.schedulesTitle')}
          description={state ? t('overview.schedulesDesc', { active: activeSchedules, total: schedules.length }) : ''}
          actions={
            <Button variant="ghost" size="sm" onClick={() => navigate('/schedules')}>
              {t('overview.seeAll')} <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          }
        />
        {!state ? (
          <SkeletonRows rows={2} />
        ) : schedules.length === 0 ? (
          <EmptyState icon={CalendarClock} title={t('schedule.empty')} description={t('schedule.emptyDesc')} className="py-6" />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {shownSchedules.map((s) => {
              const st = scheduleStatus(s);
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate('/schedules')}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-900 dark:text-slate-100">{s.name}</p>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {names.get(s.agentId) ?? s.agentId.slice(0, 8)} · {ruleText(s.rule, t)}
                      </p>
                      {s.nextRunAt && (
                        <p className="truncate text-xs text-slate-600 tabular-nums dark:text-slate-300">
                          {t('overview.nextRun', { time: fmt.zoneTime(s.nextRunAt, state.clock?.timeZone) })}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={st.tone} dot live={st.live}>
                        {t(`schedule.st_${st.key}`)}
                      </Badge>
                      {s.last?.state === 'missed' && <Badge tone="red">{t('overview.lastMissed')}</Badge>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader
            title={t('overview.agentsTitle')}
            description={t('overview.agentsDesc')}
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate('/agents')}>
                {t('overview.seeAll')} <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            }
          />
          {!state ? (
            <SkeletonRows rows={3} />
          ) : live.length === 0 ? (
            <EmptyState icon={Server} title={t('overview.noAgents')} description={t('overview.noAgentsDesc')} />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {live.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900 dark:text-slate-100">{a.name}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {a.hostname || '—'} · {t('overview.seen', { ago: fmt.ago(a.lastSeen, state.serverTime) })}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end">
                    <AgentStatusBadge agent={a} />
                    <HealthBadge agent={a} serverTime={state.serverTime} onOpen={healthDlg.open} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader
            title={t('overview.jobsTitle')}
            description={t('overview.jobsDesc')}
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate('/jobs')}>
                {t('overview.history')} <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            }
          />
          {!state ? (
            <SkeletonRows rows={4} />
          ) : jobs.length === 0 ? (
            <EmptyState icon={History} title={t('overview.noJobs')} description={t('overview.noJobsDesc')} />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {jobs.slice(0, 8).map((j) => {
                const summary = resultSummary(j, t, fmt);
                return (
                  <li key={j.id}>
                    <button
                      type="button"
                      onClick={() => openJob(j.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-slate-900 dark:text-slate-100">{taskTitle(j.type, state.tasks[j.type]?.title)}</p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {fmt.time(j.createdAt)} · {names.get(j.agentId) ?? j.agentId.slice(0, 8)}
                          {j.batchName ? ` · ${j.batchName}` : ''}
                          {summary ? ` · ${summary}` : ''}
                        </p>
                      </div>
                      <JobStatusBadge status={j.status} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      <HealthDialog agent={agents.find((a) => a.id === healthDlg.agentId)} serverTime={state?.serverTime} onClose={healthDlg.close} />
    </>
  );
}
