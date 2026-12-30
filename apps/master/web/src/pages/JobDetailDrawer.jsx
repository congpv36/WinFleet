import { AlertCircle } from 'lucide-react';
import { JobStatusBadge } from '../components/status.jsx';
import { Drawer } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { personName } from '../lib/labels.js';
import { CopyButton } from './EnrollDialog.jsx';

function Section({ title, children, actions }) {
  return (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

function KV({ rows }) {
  return (
    <dl className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200 dark:divide-slate-800 dark:ring-slate-800">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-3 gap-3 px-3 py-2 text-sm">
          <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
          <dd className="col-span-2 break-words text-slate-900 dark:text-slate-100">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const PARAM_LABEL = { username: 'detail.pUsername', password: 'detail.pPassword', dryRun: 'detail.pDryRun', expect: 'detail.pExpect' };

function ResultView({ job }) {
  const { t, fmt } = useI18n();
  const r = job.result;
  if (!r) return null;
  const yesNo = (v) => t(v ? 'common.yes' : 'common.no');
  if (Array.isArray(r.adapters)) {
    return (
      <div className="space-y-2">
        {r.adapters.map((n) => (
          <div key={n.name + n.mac} className="rounded-lg px-3 py-2 text-sm ring-1 ring-slate-200 dark:ring-slate-800">
            <p className="font-medium">{n.name}</p>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {n.mac}
              {n.ipv4?.length ? ` · ${n.ipv4.join(', ')}` : ''}
            </p>
          </div>
        ))}
      </div>
    );
  }
  if (job.type === 'web.viva88.credit' && r.loggedIn) {
    return (
      <>
        <div className="mb-3 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-indigo-50 p-3 dark:bg-indigo-500/10">
            <p className="text-xs text-indigo-700 dark:text-indigo-300">{t('detail.creditRemaining')}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {r.currency} {fmt.num(r.creditRemaining)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('detail.balance')}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {r.currency} {fmt.num(r.balance)}
            </p>
          </div>
        </div>
        <KV
          rows={[
            [t('detail.account'), r.username],
            [t('detail.loggedOut'), t(r.loggedOut ? 'detail.verified' : 'detail.notVerified')],
            ...(r.rows ?? []).map((x) => [x.title, `${x.currency ?? ''} ${x.value}`]),
          ]}
        />
      </>
    );
  }
  const rows = Object.entries(r)
    .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => [k, v === null ? '—' : typeof v === 'boolean' ? yesNo(v) : String(v)]);
  return rows.length ? <KV rows={rows} /> : null;
}

export function JobDetailDrawer({ jobId, state, onClose }) {
  const { t, fmt, taskTitle } = useI18n();
  const job = state?.jobs.find((j) => j.id === jobId);
  const agent = state?.agents.find((a) => a.id === job?.agentId);
  const raw = job ? JSON.stringify(job.result, null, 2) : '';
  const paramValue = (v) =>
    v === '***' ? t('detail.secret') : typeof v === 'boolean' ? t(v ? 'common.yes' : 'common.no') : Array.isArray(v) ? v.join(', ') : String(v);
  return (
    <Drawer
      open={!!jobId}
      onClose={onClose}
      title={job ? taskTitle(job.type, state.tasks[job.type]?.title) : t('detail.job')}
      subtitle={job ? t('detail.jobId', { id: job.id }) : undefined}
    >
      {!job ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('detail.gone')}</p>
      ) : (
        <>
          <div className="mb-6 flex items-center gap-2">
            <JobStatusBadge status={job.status} />
            {job.finishedAt && job.startedAt && (
              <span className="text-xs text-slate-500 dark:text-slate-400">{t('detail.ran', { d: fmt.duration(job.finishedAt - job.startedAt) })}</span>
            )}
          </div>

          {job.error && (
            <div className="mb-6 flex gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" role="alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p className="break-words">{job.error}</p>
            </div>
          )}

          <Section title={t('detail.info')}>
            <KV
              rows={[
                [t('detail.agent'), agent ? `${agent.name} (${agent.hostname || '—'})` : job.agentId],
                [t(job.scheduleId ? 'detail.schedule' : 'detail.batch'), job.batchName ?? '—'],
                [t('detail.created'), fmt.dateTime(job.createdAt)],
                [t('detail.createdBy'), job.createdBy ? personName(job.createdBy) : '—'],
                [t('detail.started'), fmt.dateTime(job.startedAt)],
                [t('detail.finished'), fmt.dateTime(job.finishedAt)],
                [t('detail.expires'), fmt.dateTime(job.expiresAt)],
              ]}
            />
          </Section>

          {Object.keys(job.params ?? {}).length > 0 && (
            <Section title={t('detail.params')}>
              <KV rows={Object.entries(job.params).map(([k, v]) => [PARAM_LABEL[k] ? t(PARAM_LABEL[k]) : k, paramValue(v)])} />
            </Section>
          )}

          {job.result && (
            <>
              <Section title={t('detail.result')}>
                <ResultView job={job} />
              </Section>
              <Section title={t('detail.raw')} actions={<CopyButton text={raw} />}>
                <pre className="max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 dark:bg-black/40">{raw}</pre>
              </Section>
            </>
          )}
        </>
      )}
    </Drawer>
  );
}
