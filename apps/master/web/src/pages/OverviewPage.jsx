import { Activity, AlertTriangle, ArrowRight, CircleCheck, History, PlayCircle, Server, Send } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { AgentStatusBadge, JobStatusBadge } from '../components/status.jsx';
import { HealthBadge, HealthDialog, needsCheck, useHealthDialog } from '../components/health.jsx';
import { Button, Card, CardHeader, EmptyState, SkeletonRows, StatCard } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { ACTIVE_STATUSES } from '../lib/labels.js';
import { resultSummary } from '../lib/tasks.js';

export function OverviewPage({ state, navigate, openJob }) {
  const { t, fmt, taskTitle } = useI18n();
  const agents = state?.agents ?? [];
  const jobs = state?.jobs ?? [];
  const live = agents.filter((a) => !a.revoked);
  const online = live.filter((a) => a.online).length;
  const idle = live.filter((a) => a.idle).length;
  const active = jobs.filter((j) => ACTIVE_STATUSES.includes(j.status)).length;
  const problems = jobs.filter((j) => j.status === 'fail' || j.status === 'needs_human').length;
  const names = new Map(agents.map((a) => [a.id, a.name]));
  // Máy cần người kiểm tra: agent tự báo lỗi/cảnh báo, chưa từng kết nối, hoặc mất kết nối lâu.
  const sick = live.filter((a) => needsCheck(a, state?.serverTime)).length;
  const healthDlg = useHealthDialog();

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        description={t('overview.desc')}
        actions={
          <Button variant="primary" icon={Send} onClick={() => navigate('/dispatch')}>
            {t('overview.dispatch')}
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        <StatCard icon={Server} label={t('overview.online')} value={state ? `${online}/${live.length}` : '—'} hint={t('overview.onlineHint')} onClick={() => navigate('/agents')} />
        <StatCard icon={CircleCheck} tone="green" label={t('overview.idle')} value={state ? idle : '—'} hint={t('overview.idleHint')} onClick={() => navigate('/dispatch')} />
        <StatCard icon={PlayCircle} tone="amber" label={t('overview.active')} value={state ? active : '—'} hint={t('overview.activeHint')} onClick={() => navigate('/jobs', { status: 'active' })} />
        <StatCard icon={AlertTriangle} tone="red" label={t('overview.problems')} value={state ? problems : '—'} hint={t('overview.problemsHint')} onClick={() => navigate('/jobs', { status: 'problem' })} />
        <StatCard icon={Activity} tone={sick ? 'red' : 'green'} label={t('overview.needCheck')} value={state ? sick : '—'} hint={t('overview.needCheckHint')} onClick={() => navigate('/agents')} />
      </div>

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
