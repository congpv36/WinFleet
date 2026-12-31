import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarClock, Check, FileStack, Layers, Plus, Save, Send, Server, Trash2, X } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Button, Card, Checkbox, ConfirmDialog, EmptyState, Field, Input, PasswordInput, Select, SkeletonRows, useToast } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { cx } from '../lib/cx.js';
import { agentStatus } from '../lib/labels.js';
import { browserMissing, playwinMissing } from '../components/apps.jsx';
import { agentIssues } from '../components/health.jsx';
import { ScheduleFields } from '../components/ScheduleFields.jsx';
import { emptyWhen, ruleOf, wallClock, whenErrors, whenOf, zoneLabel } from '../lib/schedule.js';
import { forgetLogin, hasAnySavedLogin, isLoginTask, keepsSecret, makeStep, saveLogin, selectableTasks, stepParams, storedStep } from '../lib/tasks.js';

export const emptyDraft = () => ({ workflowId: '', name: '', steps: [], agentId: '', saveCreds: hasAnySavedLogin(), mode: 'now', scheduleId: '', when: emptyWhen() });

export const scheduleDraft = (s) => ({ ...emptyDraft(), name: s.name, steps: s.steps.map(storedStep), agentId: s.agentId, mode: 'schedule', scheduleId: s.id, when: whenOf(s) });

function stepErrors(step) {
  if (!isLoginTask(step.type)) return null;
  const e = {};
  if (!step.username.trim()) e.username = 'dispatch.needUser';
  if (!step.password && !keepsSecret(step)) e.password = 'dispatch.needPass';
  return Object.keys(e).length ? e : null;
}

function StepCard({ index, total, step, tasks, errors, onChange, onMove, onRemove }) {
  const { t, taskTitle } = useI18n();
  const n = index + 1;
  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:ring-slate-300 dark:bg-slate-900 dark:ring-slate-800 dark:hover:ring-slate-700">
      <div className="flex items-start gap-3">
        <span className="mt-1.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400">
          {n}
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <Select aria-label={t('dispatch.stepType', { n })} value={step.type} onChange={(e) => onChange(makeStep(e.target.value))}>
            {selectableTasks(tasks, step.type).map(([type, title]) => (
              <option key={type} value={type}>
                {taskTitle(type, title)}
              </option>
            ))}
          </Select>
          {isLoginTask(step.type) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t('dispatch.username')} error={errors?.username && t(errors.username)}>
                {(id, invalid) => (
                  <Input id={id} invalid={invalid} value={step.username} maxLength={100} autoComplete="off" onChange={(e) => onChange({ ...step, username: e.target.value })} />
                )}
              </Field>
              <Field label={t('dispatch.password')} error={errors?.password && t(errors.password)}>
                {(id, invalid) => (
                  <PasswordInput id={id} invalid={invalid} value={step.password} maxLength={200} placeholder={keepsSecret(step) ? t('schedule.keepPass') : undefined} onChange={(e) => onChange({ ...step, password: e.target.value })} />
                )}
              </Field>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col gap-0.5 sm:flex-row">
          <Button variant="ghost" size="icon" icon={ArrowUp} disabled={index === 0} onClick={() => onMove(-1)} aria-label={t('dispatch.up', { n })} title={t('dispatch.up', { n })} />
          <Button variant="ghost" size="icon" icon={ArrowDown} disabled={index === total - 1} onClick={() => onMove(1)} aria-label={t('dispatch.down', { n })} title={t('dispatch.down', { n })} />
          <Button variant="danger-ghost" size="icon" icon={X} onClick={onRemove} aria-label={t('dispatch.remove', { n })} title={t('dispatch.remove', { n })} />
        </div>
      </div>
    </li>
  );
}

function AgentPicker({ agents, tasks, need, value, onChange, anyState }) {
  const { t, taskTitle } = useI18n();
  const list = agents.filter((a) => !a.revoked);
  if (!list.length) return <EmptyState icon={Server} title={t('dispatch.noAgents')} className="py-6" />;
  return (
    <div className="space-y-2" role="radiogroup" aria-label={t('dispatch.pickAgent')}>
      {list.map((a) => {
        const st = agentStatus(a, t);
        const missing = need.filter((x) => !a.capabilities.includes(x));
        const ok = (anyState || a.idle) && missing.length === 0;
        const reason = !ok && (!a.online || !a.idle) && !missing.length ? st.label : missing.length ? t('dispatch.missingCaps', { list: missing.map((x) => taskTitle(x, tasks[x]?.title)).join(', ') }) : null;
        const selected = value === a.id;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!ok}
            onClick={() => onChange(a.id)}
            className={cx(
              'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ring-1 transition',
              selected ? 'bg-indigo-50 ring-2 ring-indigo-500 dark:bg-indigo-500/10' : 'ring-slate-200 hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800/60',
              !ok && 'cursor-not-allowed opacity-50 hover:bg-transparent',
            )}
          >
            <span className={cx('flex size-4 shrink-0 items-center justify-center rounded-full ring-1', selected ? 'bg-indigo-600 ring-indigo-600' : 'ring-slate-300 dark:ring-slate-600')}>
              {selected && <Check className="size-3 text-white" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-slate-900 dark:text-slate-100">{a.name}</span>
              <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{reason ?? (a.idle ? t('dispatch.idleOn', { host: a.hostname || '—' }) : `${a.hostname || '—'} · ${st.label}`)}</span>
            </span>
            <span className={cx('size-2 shrink-0 rounded-full', a.idle && !missing.length ? 'bg-emerald-500' : a.online ? 'bg-amber-500' : 'bg-slate-400')} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export function DispatchPage({ state, draft, setDraft, route, navigate, refresh }) {
  const { t, fmt, errMsg } = useI18n();
  const toast = useToast();
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingWf, setSavingWf] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const tasks = state?.tasks ?? {};
  const types = selectableTasks(tasks);
  const workflows = state?.workflows ?? [];
  const agents = state?.agents ?? [];
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const setSteps = (fn) => setDraft((d) => ({ ...d, steps: fn(d.steps) }));

  useEffect(() => {
    if (route.query.agent) set({ agentId: route.query.agent });
  }, [route.query.agent]);

  const need = useMemo(() => [...new Set(draft.steps.map((s) => s.type))], [draft.steps]);
  const selectedAgent = agents.find((a) => a.id === draft.agentId);
  const scheduling = draft.mode === 'schedule';
  const clock = wallClock(state);
  const when = draft.when.date ? draft.when : { ...draft.when, date: clock.date };
  const whenErr = scheduling ? whenErrors(when, clock) : null;
  const agentOk = selectedAgent && !selectedAgent.revoked && (scheduling || selectedAgent.idle) && need.every((x) => selectedAgent.capabilities.includes(x));
  const errors = draft.steps.map(stepErrors);
  const wf = workflows.find((w) => w.id === draft.workflowId);

  function addStep() {
    if (!types.length) return;
    const used = new Set(draft.steps.map((s) => s.type));
    setSteps((s) => [...s, makeStep((types.find(([x]) => !used.has(x)) ?? types[0])[0])]);
  }

  function loadWorkflow(id) {
    const w = workflows.find((x) => x.id === id);
    setTried(false);
    if (!w) return set({ workflowId: '' });
    set({ workflowId: w.id, name: w.name, steps: w.steps.map((s) => makeStep(s.type, { username: s.params.username ?? '' })) });
  }

  async function saveWorkflow() {
    const name = draft.name.trim();
    if (!name) return toast.error(t('dispatch.needName'));
    if (!draft.steps.length) return toast.error(t('dispatch.needStepTemplate'));
    setSavingWf(true);
    try {
      const w = await api(draft.workflowId ? `/api/workflows/${draft.workflowId}` : '/api/workflows', {
        method: draft.workflowId ? 'PUT' : 'POST',
        body: { name, steps: draft.steps.map((s) => ({ type: s.type, params: stepParams(s, false) })) },
      });
      await refresh();
      set({ workflowId: w.id, name: w.name });
      toast.success(t('dispatch.saved', { name: w.name }), { description: t('dispatch.savedDesc') });
    } catch (e) {
      toast.error(t('dispatch.saveFail'), { description: errMsg(e) });
    } finally {
      setSavingWf(false);
    }
  }

  async function deleteWorkflow() {
    try {
      await api(`/api/workflows/${wf.id}`, { method: 'DELETE' });
      toast.success(t('dispatch.deleted', { name: wf.name }));
      set({ workflowId: '' });
      refresh();
    } catch (e) {
      toast.error(t('dispatch.deleteFail'), { description: errMsg(e) });
    } finally {
      setConfirmDelete(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    if (!draft.steps.length) return toast.error(t('dispatch.needStep'));
    if (errors.some(Boolean)) return toast.error(t('dispatch.missing'), { description: t('dispatch.missingDesc') });
    if (scheduling && !draft.name.trim()) return toast.error(t('schedule.needName'));
    if (whenErr) return toast.error(t('dispatch.missing'), { description: t(Object.values(whenErr)[0]) });
    if (!agentOk) return toast.error(t(scheduling ? 'schedule.pickAgent' : 'dispatch.pickToast'));
    setSending(true);
    try {
      if (scheduling) {
        const s = await api(draft.scheduleId ? `/api/schedules/${draft.scheduleId}` : '/api/schedules', {
          method: draft.scheduleId ? 'PUT' : 'POST',
          body: {
            name: draft.name.trim(),
            agentId: draft.agentId,
            rule: ruleOf(when),
            graceMin: Number(when.graceMin),
            steps: draft.steps.map((x) => ({ type: x.type, params: stepParams(x, true), ...(keepsSecret(x) ? { secretFrom: x.secretFrom } : {}) })),
          },
        });
        toast.success(t('schedule.saved', { name: s.name }), { description: s.nextRunAt ? t('schedule.savedNext', { time: fmt.zoneTime(s.nextRunAt, state.clock?.timeZone) }) : undefined });
        setDraft(emptyDraft());
        await refresh();
        navigate('/schedules');
        return;
      }
      const r = await api('/api/batches', {
        method: 'POST',
        body: {
          agentId: draft.agentId,
          name: draft.name.trim() || undefined,
          workflowId: draft.workflowId || undefined,
          steps: draft.steps.map((s) => ({ type: s.type, params: stepParams(s, true) })),
        },
      });
      for (const s of draft.steps) {
        if (!isLoginTask(s.type)) continue;
        if (draft.saveCreds) saveLogin(s.type, s.username.trim(), s.password);
        else forgetLogin(s.type);
      }
      toast.success(t('dispatch.sent', { n: r.jobs.length, agent: selectedAgent.name }), {
        description: t('dispatch.sentDesc', { name: r.name }),
        action: { label: t('dispatch.viewHistory'), onClick: () => navigate('/jobs', { batch: r.batchId }) },
      });
      setTried(false);
      set({ agentId: '' });
      refresh();
    } catch (err) {
      toast.error(t(scheduling ? 'schedule.saveFail' : 'dispatch.sendFail'), { description: errMsg(err) });
      refresh();
    } finally {
      setSending(false);
    }
  }

  if (!state) {
    return (
      <>
        <PageHeader title={t('dispatch.title')} />
        <Card>
          <SkeletonRows rows={5} />
        </Card>
      </>
    );
  }

  return (
    <form onSubmit={submit} noValidate autoComplete="off">
      <PageHeader title={t('dispatch.title')} description={t('dispatch.desc')} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="p-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field label={t('dispatch.template')} className="w-full sm:w-56">
                {(id) => (
                  <Select id={id} value={draft.workflowId} onChange={(e) => loadWorkflow(e.target.value)}>
                    <option value="">{t('dispatch.newTemplate')}</option>
                    {workflows.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('dispatch.name')} className="min-w-48 flex-1">
                {(id) => <Input id={id} value={draft.name} maxLength={60} placeholder={t('dispatch.namePh')} onChange={(e) => set({ name: e.target.value })} />}
              </Field>
              <div className="flex gap-2">
                <Button icon={Save} loading={savingWf} onClick={saveWorkflow}>
                  {t(draft.workflowId ? 'dispatch.save' : 'dispatch.saveAs')}
                </Button>
                {wf && (
                  <Button variant="danger-ghost" icon={Trash2} onClick={() => setConfirmDelete(true)} aria-label={t('dispatch.deleteTemplate')} title={t('dispatch.deleteTemplate')} />
                )}
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('dispatch.templateNote')}</p>
          </Card>

          {draft.steps.length === 0 ? (
            <Card>
              <EmptyState
                icon={Layers}
                title={t('dispatch.empty')}
                description={t('dispatch.emptyDesc')}
                action={
                  <Button variant="primary" icon={Plus} onClick={addStep}>
                    {t('dispatch.add')}
                  </Button>
                }
              />
            </Card>
          ) : (
            <>
              <ol className="space-y-3">
                {draft.steps.map((step, i) => (
                  <StepCard
                    key={step.key}
                    index={i}
                    total={draft.steps.length}
                    step={step}
                    tasks={tasks}
                    errors={tried ? errors[i] : null}
                    onChange={(next) => setSteps((s) => s.map((x, j) => (j === i ? { ...next, key: x.key } : x)))}
                    onMove={(d) =>
                      setSteps((s) => {
                        const a = [...s];
                        [a[i], a[i + d]] = [a[i + d], a[i]];
                        return a;
                      })
                    }
                    onRemove={() => setSteps((s) => s.filter((_, j) => j !== i))}
                  />
                ))}
              </ol>
              <button
                type="button"
                onClick={addStep}
                disabled={draft.steps.length >= 10}
                className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 py-3 text-sm font-medium text-slate-500 transition hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:border-indigo-500 dark:hover:text-indigo-400"
              >
                <Plus className="size-4" aria-hidden /> {t('dispatch.add')} {draft.steps.length >= 10 && t('dispatch.addMax')}
              </button>
            </>
          )}
        </div>

        <Card className="p-4 lg:sticky lg:top-6">
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800" role="radiogroup" aria-label={t('schedule.mode')}>
            {['now', 'schedule'].map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={draft.mode === m}
                disabled={!!draft.scheduleId && m === 'now'}
                onClick={() => set({ mode: m })}
                className={cx(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
                  draft.mode === m ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400',
                )}
              >
                {t(`schedule.mode_${m}`)}
              </button>
            ))}
          </div>
          {draft.scheduleId && (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:bg-indigo-500/10 dark:text-indigo-300">
              <span>{t('schedule.editing')}</span>
              <Button size="sm" variant="ghost" onClick={() => (setDraft(emptyDraft()), navigate('/schedules'))}>
                {t('schedule.cancelEdit')}
              </Button>
            </div>
          )}
          {scheduling && (
            <div className="mb-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <ScheduleFields value={when} errors={tried ? whenErr : null} onChange={(next) => set({ when: next })} clock={clock} zone={zoneLabel(state)} />
            </div>
          )}
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('dispatch.agentTitle')}</h2>
          <p className="mt-0.5 mb-3 text-xs text-slate-500 dark:text-slate-400">{t(scheduling ? 'schedule.agentDesc' : 'dispatch.agentDesc')}</p>
          <AgentPicker anyState={scheduling} agents={agents} tasks={tasks} need={need} value={draft.agentId} onChange={(id) => set({ agentId: id })} />
          {tried && !agentOk && <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{t(scheduling ? 'schedule.pickAgent' : 'dispatch.mustPick')}</p>}
          {selectedAgent && need.some((type) => type.startsWith('app.playwin.')) && playwinMissing(selectedAgent) && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" title={selectedAgent.playwin.error || ''}>
              {t('dispatch.noPlaywin', { name: selectedAgent.name })}
            </p>
          )}
          {selectedAgent && agentIssues(selectedAgent, state?.serverTime).errors.length > 0 && (
            <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-500/10 dark:text-rose-300">
              {t('dispatch.healthError', {
                name: selectedAgent.name,
                list: agentIssues(selectedAgent, state?.serverTime)
                  .errors.map((c) => t(`health.check.${c.id}`))
                  .join(', '),
              })}
            </p>
          )}
          {selectedAgent && need.includes('web.viva88.credit') && browserMissing(selectedAgent) && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" title={selectedAgent.browser.error || ''}>
              {t('dispatch.noBrowser', { name: selectedAgent.name })}
            </p>
          )}

          <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            {!scheduling && <Checkbox label={t('dispatch.saveCreds')} checked={draft.saveCreds} onChange={(e) => set({ saveCreds: e.target.checked })} />}
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
              <FileStack className="size-4 shrink-0" aria-hidden />
              <span>
                {t('dispatch.summary', { n: draft.steps.length })}
                {need.length > 1 ? t('dispatch.parallel', { k: need.length }) : ''}
                {selectedAgent && agentOk ? ` → ${selectedAgent.name}` : ''}
              </span>
            </div>
            <Button type="submit" variant="primary" size="lg" icon={scheduling ? CalendarClock : Send} loading={sending} className="w-full" disabled={!draft.steps.length}>
              {t(scheduling ? (draft.scheduleId ? 'schedule.saveEdit' : 'schedule.submit') : 'dispatch.submit')}
            </Button>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t(scheduling ? 'schedule.passwordNote' : 'dispatch.passwordNote')}</p>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        danger
        title={t('dispatch.deleteTitle')}
        message={wf ? t('dispatch.deleteMsg', { name: wf.name }) : ''}
        confirmLabel={t('dispatch.deleteTemplate')}
        onConfirm={deleteWorkflow}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}
