import { useState } from 'react';
import { Activity, Copy, Plus, Send, Server, ShieldOff } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { AgentStatusBadge } from '../components/status.jsx';
import { BrowserInfo, PlaywinInfo } from '../components/apps.jsx';
import { HealthBadge, HealthDialog, useHealthDialog } from '../components/health.jsx';
import { Button, Card, Checkbox, ConfirmDialog, EmptyState, Menu, SkeletonRows, Tag, useToast } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { cmpVersion } from '../lib/labels.js';
import { EnrollDialog } from './EnrollDialog.jsx';

const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';

export function AgentsPage({ state, navigate, refresh }) {
  const { t, fmt, taskTitle, errMsg } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [revoking, setRevoking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showRevoked, setShowRevoked] = useState(false);
  const healthDlg = useHealthDialog();
  const all = state?.agents ?? [];
  const revokedCount = all.filter((a) => a.revoked).length;
  const agents = showRevoked ? all : all.filter((a) => !a.revoked);
  const latest = (state?.releases ?? []).map((r) => r.version).sort(cmpVersion).at(-1);

  async function copyId(a) {
    try {
      await navigator.clipboard.writeText(a.id);
      toast.success(t('agents.idCopied', { name: a.name }));
    } catch {
      toast.error(t('agents.copyFail'));
    }
  }

  async function revoke() {
    setBusy(true);
    try {
      await api(`/api/agents/${revoking.id}/revoke`, { method: 'POST', body: {} });
      toast.success(t('agents.revoked', { name: revoking.name }));
      refresh();
    } catch (e) {
      toast.error(t('agents.revokeFail'), { description: errMsg(e) });
    } finally {
      setBusy(false);
      setRevoking(null);
    }
  }

  return (
    <>
      <PageHeader
        title={t('agents.title')}
        description={t('agents.desc')}
        actions={
          can('agents.manage') && (
            <Button variant="primary" icon={Plus} onClick={() => setEnrollOpen(true)}>
              {t('agents.add')}
            </Button>
          )
        }
      />
      {revokedCount > 0 && (
        <div className="mb-3 flex justify-end">
          <Checkbox
            label={t('agents.showRevoked', { n: revokedCount })}
            checked={showRevoked}
            onChange={(e) => setShowRevoked(e.target.checked)}
          />
        </div>
      )}
      <Card>
        {!state ? (
          <SkeletonRows rows={3} />
        ) : all.length === 0 ? (
          <EmptyState
            icon={Server}
            title={t('agents.empty')}
            description={t('agents.emptyDesc')}
            action={
              can('agents.manage') && (
                <Button variant="primary" icon={Plus} onClick={() => setEnrollOpen(true)}>
                  {t('agents.add')}
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={TH}>{t('agents.colAgent')}</th>
                  <th className={TH}>{t('agents.colMachine')}</th>
                  <th className={TH}>{t('agents.colStatus')}</th>
                  <th className={TH}>{t('agents.colLastSeen')}</th>
                  <th className={TH}>{t('agents.colCaps')}</th>
                  <th className={TH}>
                    <span className="sr-only">{t('agents.colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {agents.map((a) => (
                  <tr key={a.id} className={a.revoked ? 'opacity-60' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'}>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{a.name}</p>
                      <p className="font-mono text-[11px] text-slate-400" title={a.id}>
                        {a.id.slice(0, 8)} · v{a.version || '?'}
                      </p>
                      {latest && can('releases.manage') && !a.revoked && cmpVersion(a.version, latest) < 0 && (
                        <button
                          type="button"
                          onClick={() => navigate('/updates')}
                          className="mt-1 rounded text-[11px] font-medium text-amber-700 hover:underline dark:text-amber-400"
                          title={t('agents.outdatedHint', { v: latest })}
                        >
                          {t('agents.outdated')}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="text-slate-700 dark:text-slate-300">{a.hostname || '—'}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{a.platform || '—'}</p>
                      {!a.revoked && <PlaywinInfo agent={a} />}
                      {!a.revoked && <BrowserInfo agent={a} />}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <AgentStatusBadge agent={a} />
                      <HealthBadge agent={a} serverTime={state.serverTime} onOpen={healthDlg.open} />
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap text-slate-600 dark:text-slate-400">{fmt.ago(a.lastSeen, state.serverTime)}</td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex max-w-xs flex-wrap gap-1">
                        {a.capabilities.map((c) => (
                          <Tag key={c}>{taskTitle(c, state.tasks[c]?.title)}</Tag>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex justify-end gap-1">
                        {a.idle && can('jobs.dispatch') && (
                          <Button size="sm" icon={Send} onClick={() => navigate('/dispatch', { agent: a.id })}>
                            {t('agents.dispatch')}
                          </Button>
                        )}
                        <Menu
                          label={t('agents.more', { name: a.name })}
                          items={[
                            ...(a.revoked ? [] : [{ label: t('health.menuItem'), icon: Activity, onSelect: () => healthDlg.open(a) }]),
                            { label: t('agents.copyId'), icon: Copy, onSelect: () => copyId(a) },
                            ...(a.revoked || !can('agents.manage')
                              ? []
                              : [
                                  { separator: true },
                                  { label: t('agents.revokeItem'), hint: t('agents.revokeHint'), icon: ShieldOff, danger: true, onSelect: () => setRevoking(a) },
                                ]),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <EnrollDialog open={enrollOpen} onClose={() => setEnrollOpen(false)} />
      <HealthDialog agent={all.find((a) => a.id === healthDlg.agentId)} serverTime={state?.serverTime} onClose={healthDlg.close} />
      <ConfirmDialog
        open={!!revoking}
        danger
        title={t('agents.revokeTitle')}
        message={
          revoking && (
            <div className="space-y-2">
              <p>{t('agents.revokeMsg', { name: revoking.name })}</p>
              <p className="font-medium text-slate-800 dark:text-slate-100">{t('agents.revokeWarn')}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('agents.revokeAlt')}</p>
            </div>
          )
        }
        confirmLabel={t('agents.revokeConfirm')}
        loading={busy}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </>
  );
}
