import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Badge, Button, Card, EmptyState, Select, SkeletonRows } from '../components/ui/index.js';
import { personName } from '../lib/labels.js';
import { useI18n } from '../i18n/index.jsx';

const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';
const TONE = { revoke: 'red', clear: 'red', delete: 'red', create: 'blue', enroll: 'green', connect: 'green', disconnect: 'gray', result: 'gray', update: 'blue', login_failed: 'red', reset_password: 'amber', health_error: 'red', health_ok: 'green', crash: 'red', offline_long: 'amber', missed: 'red', auto_pause: 'red' };
const toneOf = (action) => TONE[action.split('.').pop()] ?? 'gray';
const isUuid = (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);

export function AuditPage({ state }) {
  const { t, fmt, taskTitle, auditLabel, errMsg } = useI18n();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [action, setAction] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await api('/api/audit?limit=300'));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const names = useMemo(() => new Map((state?.agents ?? []).map((a) => [a.id, a.name])), [state]);
  const tasks = state?.tasks ?? {};
  const actions = useMemo(() => [...new Set((rows ?? []).map((r) => r.action))].sort(), [rows]);
  const shown = (rows ?? []).filter((r) => !action || r.action === action);

  const detailText = (detail) => {
    if (!detail || typeof detail !== 'object') return '';
    return Object.entries(detail)
      .map(([k, v]) => {
        if (k === 'role') return `${t('users.role')}: ${t(`users.roles.${v}`)}`;
        if (k === 'disabled') return t(v ? 'users.stDisabled' : 'users.stActive');
        if (k === 'username') return v;
        if (k === 'agentId' && names.get(v)) return `${t('audit.dAgent')}: ${names.get(v)}`;
        if (k === 'type' && tasks[v]) return `${t('audit.dTask')}: ${taskTitle(v, tasks[v].title)}`;
        if (k === 'steps' && Array.isArray(v)) return `${t('audit.dSteps')}: ${v.map((x) => taskTitle(x, tasks[x]?.title)).join(', ')}`;
        if (k === 'errors' && Array.isArray(v)) return v.map((e) => `${t(`health.check.${e?.id}`)}${e?.value ? ` (${e.value})` : ''}`).join(', ');
        if (k === 'fixed' && Array.isArray(v)) return `${t('audit.dFixed')}: ${v.map((id) => t(`health.check.${id}`)).join(', ')}`;
        if (k === 'reason' && detail.scheduleId) return t(`schedule.reason.${v}`);
        if (k === 'at' && Number.isFinite(v)) return fmt.dateTime(v);
        if (k === 'minutes' && Number.isFinite(v)) return t('audit.dOffline', { n: v });
        if (isUuid(v)) return `${k}: ${v.slice(0, 8)}`;
        return `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`;
      })
      .join(' · ');
  };

  return (
    <>
      <PageHeader
        title={t('audit.title')}
        description={t('audit.desc')}
        actions={
          <Button icon={RefreshCw} loading={loading} onClick={load}>
            {t('audit.reload')}
          </Button>
        }
      />
      <Card>
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <Select className="sm:w-64" value={action} onChange={(e) => setAction(e.target.value)} aria-label={t('audit.filter')}>
            <option value="">{t('audit.allActions')}</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {auditLabel(a)}
              </option>
            ))}
          </Select>
        </div>
        {error ? (
          <p className="p-5 text-sm text-rose-600 dark:text-rose-400">{errMsg(error)}</p>
        ) : !rows ? (
          <SkeletonRows rows={6} />
        ) : shown.length === 0 ? (
          <EmptyState icon={ClipboardList} title={t('audit.empty')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={TH}>{t('audit.colTime')}</th>
                  <th className={TH}>{t('audit.colActor')}</th>
                  <th className={TH}>{t('audit.colAction')}</th>
                  <th className={TH}>{t('audit.colDetail')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((r) => {
                  const text = detailText(r.detail);
                  const actorId = r.actor?.startsWith('agent:') ? r.actor.slice(6) : r.actor;
                  const actor = names.get(actorId) ?? (isUuid(actorId) ? actorId.slice(0, 8) : personName(r.actor));
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">{fmt.dateTime(r.ts)}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">{actor ?? '—'}</td>
                      <td className="px-4 py-2.5">
                        <Badge tone={toneOf(r.action)}>{auditLabel(r.action)}</Badge>
                      </td>
                      <td className="max-w-md truncate px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400" title={text}>
                        {text || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
