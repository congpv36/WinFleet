// Trang Cập nhật: tải bản agent mới (.update) lên Master, chọn agent để cập nhật, theo dõi, hủy / thử lại.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Package, Pencil, RefreshCw, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { api, apiUpload } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Badge, Button, Card, CardHeader, Checkbox, ConfirmDialog, EmptyState, Field, Modal, Select, SkeletonRows, inputClass, useToast } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { UPDATE_STATE, cmpVersion } from '../lib/labels.js';

const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
/** Ghi chú bản phát hành: tối đa (khớp Master). */
const MAX_NOTE = 500;

/** Đọc ghi chú lúc đóng gói (--note) trong dòng đầu của file .update; lỗi thì trả ''. */
async function readPackNote(file) {
  try {
    const head = await file.slice(0, 4096).text();
    const nl = head.indexOf('\n');
    const h = JSON.parse(nl >= 0 ? head.slice(0, nl) : head);
    return typeof h.note === 'string' ? h.note.slice(0, MAX_NOTE) : '';
  } catch {
    return '';
  }
}

function NoteBox({ id, value, onChange, autoFocus }) {
  const { t } = useI18n();
  return (
    <textarea
      id={id}
      rows={3}
      maxLength={MAX_NOTE}
      value={value}
      data-autofocus={autoFocus ? '' : undefined}
      placeholder={t('updates.notePlaceholder')}
      onChange={(e) => onChange(e.target.value)}
      className={`${inputClass(false)} h-auto! resize-y py-2`}
    />
  );
}

export function UpdateStateBadge({ agent }) {
  const { t } = useI18n();
  if (!agent.targetVersion || !agent.updateState) return null;
  const s = UPDATE_STATE[agent.updateState] ?? { tone: 'gray' };
  return (
    <Badge tone={s.tone} dot live={s.live}>
      {t(`updates.state.${agent.updateState}`, { v: agent.targetVersion })}
    </Badge>
  );
}

/** Lý do agent không chọn được cho bản `version` (null = chọn được). */
function blockReason(a, version) {
  if (cmpVersion(a.version, version) >= 0) return 'newer';
  if (a.online && a.selfUpdate === false) return 'notSupported';
  return null;
}

export function UpdatesPage({ state, refresh }) {
  const { t, fmt, errMsg } = useI18n();
  const toast = useToast();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(null); // { version, note }
  const [savingNote, setSavingNote] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [version, setVersion] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const releases = useMemo(() => [...(state?.releases ?? [])].sort((a, b) => cmpVersion(b.version, a.version)), [state?.releases]);
  const agents = useMemo(() => (state?.agents ?? []).filter((a) => !a.revoked), [state?.agents]);
  // Mặc định chọn bản mới nhất; bản đang chọn bị xóa thì quay về bản mới nhất.
  useEffect(() => {
    if (releases.length && !releases.some((r) => r.version === version)) setVersion(releases[0].version);
  }, [releases, version]);
  // Bỏ chọn các agent không còn chọn được (đã lên bản mới, bị thu hồi...).
  useEffect(() => {
    setSelected((prev) => {
      const ok = new Set([...prev].filter((id) => agents.some((a) => a.id === id && !blockReason(a, version))));
      return ok.size === prev.size ? prev : ok;
    });
  }, [agents, version]);

  const eligible = agents.filter((a) => !blockReason(a, version));
  const allChecked = eligible.length > 0 && eligible.every((a) => selected.has(a.id));
  const toggle = (id, on) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  async function upload() {
    if (!file) return;
    setUploading(true);
    try {
      const r = await apiUpload(`/api/releases?note=${encodeURIComponent(note.trim())}`, file);
      toast.success(
        t('updates.uploaded', { v: r.version }),
        r.pruned?.length ? { description: t('updates.pruned', { list: r.pruned.join(', ') }) } : undefined,
      );
      setFile(null);
      setNote('');
      if (fileRef.current) fileRef.current.value = '';
      setVersion(r.version);
      refresh();
    } catch (e) {
      toast.error(t('updates.uploadFail'), { description: errMsg(e) });
    } finally {
      setUploading(false);
    }
  }

  async function rollout() {
    setBusy(true);
    try {
      const r = await api(`/api/releases/${version}/rollout`, { method: 'POST', body: { agentIds: [...selected] } });
      toast.success(t('updates.rolledOut', { n: r.targeted.length, v: version }), r.skipped.length ? { description: t('updates.skipped', { n: r.skipped.length }) } : undefined);
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast.error(t('updates.rolloutFail'), { description: errMsg(e) });
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  async function agentAction(a, action) {
    try {
      await api(`/api/agents/${a.id}/update/${action}`, { method: 'POST', body: {} });
      toast.success(t(action === 'cancel' ? 'updates.cancelled' : 'updates.retried', { name: a.name }));
      refresh();
    } catch (e) {
      toast.error(t('updates.actionFail'), { description: errMsg(e) });
    }
  }

  async function saveNote() {
    setSavingNote(true);
    try {
      await api(`/api/releases/${editing.version}/note`, { method: 'PUT', body: { note: editing.note } });
      toast.success(t('updates.noteSaved', { v: editing.version }));
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error(t('updates.noteFail'), { description: errMsg(e) });
    } finally {
      setSavingNote(false);
    }
  }

  async function removeRelease() {
    try {
      await api(`/api/releases/${deleting.version}`, { method: 'DELETE' });
      toast.success(t('updates.deleted', { v: deleting.version }));
      refresh();
    } catch (e) {
      toast.error(t('updates.deleteFail'), { description: errMsg(e) });
    } finally {
      setDeleting(null);
    }
  }

  const chosen = agents.filter((a) => selected.has(a.id));
  const chosenNote = releases.find((r) => r.version === version)?.note;

  return (
    <>
      <PageHeader title={t('updates.title')} description={t('updates.desc')} />

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader title={t('updates.uploadTitle')} description={t('updates.uploadDesc')} />
          <div className="space-y-4 p-5">
            <Field label={t('updates.file')} hint={t('updates.fileHint')}>
              {(id) => (
              <input
                id={id}
                ref={fileRef}
                type="file"
                accept=".update"
                onChange={async (e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  setNote(f ? await readPackNote(f) : '');
                }}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-400 dark:file:bg-slate-800 dark:file:text-slate-200"
              />
              )}
            </Field>
            <Field label={t('updates.note')} hint={t('updates.noteHint')}>
              {(id) => <NoteBox id={id} value={note} onChange={setNote} />}
            </Field>
            <Button variant="primary" icon={Upload} loading={uploading} disabled={!file} onClick={upload}>
              {t('updates.upload')}
            </Button>
          </div>
        </Card>

        <Card className="min-w-0 lg:col-span-3">
          <CardHeader title={t('updates.releasesTitle')} description={state ? t('updates.keepHint', { n: state.releaseKeep ?? 5 }) : undefined} />
          {!state ? (
            <SkeletonRows rows={2} />
          ) : releases.length === 0 ? (
            <EmptyState icon={Package} title={t('updates.noReleases')} description={t('updates.noReleasesDesc')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead className="border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className={TH}>{t('updates.colVersion')}</th>
                    <th className={TH}>{t('updates.colSize')}</th>
                    <th className={TH}>{t('updates.colUploaded')}</th>
                    <th className={TH}>{t('updates.colRunning')}</th>
                    <th className={TH}>
                      <span className="sr-only">{t('agents.colActions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {releases.map((r) => {
                    const running = agents.filter((a) => a.version === r.version).length;
                    const inUse = agents.some((a) => a.targetVersion === r.version && a.updateState !== 'done');
                    return (
                      <tr key={r.version}>
                        <td className="px-4 py-3">
                          <p className="font-mono font-medium text-slate-900 dark:text-slate-100">{r.version}</p>
                          {r.note ? (
                            <p className="mt-0.5 min-w-40 text-sm whitespace-pre-line text-slate-700 dark:text-slate-300">{r.note}</p>
                          ) : (
                            <p className="mt-0.5 text-sm text-slate-400">{t('updates.noNote')}</p>
                          )}
                          <p className="font-mono text-[11px] text-slate-400" title={r.sha256}>
                            sha256 {r.sha256.slice(0, 12)}…
                          </p>
                        </td>
                        <td className="px-4 py-3 text-sm whitespace-nowrap text-slate-600 dark:text-slate-400">{mb(r.size)}</td>
                        <td className="px-4 py-3 text-sm whitespace-nowrap text-slate-600 dark:text-slate-400">{fmt.dateTime(r.createdAt)}</td>
                        <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-400">{t('updates.runningN', { n: running })}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <Button
                            size="icon"
                            variant="ghost"
                            icon={Pencil}
                            onClick={() => setEditing({ version: r.version, note: r.note ?? '' })}
                            aria-label={t('updates.editNote', { v: r.version })}
                            title={t('updates.editNote', { v: r.version })}
                          />
                          <Button
                            size="icon"
                            variant="danger-ghost"
                            icon={Trash2}
                            disabled={inUse}
                            title={inUse ? t('updates.inUse') : undefined}
                            onClick={() => setDeleting(r)}
                            aria-label={t('updates.deleteRelease', { v: r.version })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title={t('updates.rolloutTitle')}
          description={t('updates.rolloutDesc')}
          actions={
            releases.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="upd-version" className="text-sm text-slate-600 dark:text-slate-400">
                  {t('updates.targetVersion')}
                </label>
                <div className="w-28">
                  <Select id="upd-version" value={version} onChange={(e) => setVersion(e.target.value)}>
                  {releases.map((r) => (
                    <option key={r.version} value={r.version}>
                      {r.version}
                    </option>
                  ))}
                  </Select>
                </div>
                <Button variant="primary" icon={RefreshCw} disabled={!selected.size} onClick={() => setConfirmOpen(true)}>
                  {t('updates.rolloutBtn', { n: selected.size })}
                </Button>
              </div>
            )
          }
        />
        {!state ? (
          <SkeletonRows rows={3} />
        ) : agents.length === 0 ? (
          <EmptyState title={t('agents.empty')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={`${TH} w-10`}>
                    <Checkbox
                      aria-label={t('updates.selectAll')}
                      checked={allChecked}
                      disabled={!releases.length || !eligible.length}
                      onChange={(e) => setSelected(e.target.checked ? new Set(eligible.map((a) => a.id)) : new Set())}
                    />
                  </th>
                  <th className={TH}>{t('agents.colAgent')}</th>
                  <th className={TH}>{t('updates.colCurrent')}</th>
                  <th className={TH}>{t('updates.colUpdate')}</th>
                  <th className={TH}>
                    <span className="sr-only">{t('agents.colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {agents.map((a) => {
                  const reason = releases.length ? blockReason(a, version) : 'noRelease';
                  const active = a.targetVersion && a.updateState && a.updateState !== 'done';
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 align-top">
                        <Checkbox
                          aria-label={t('updates.selectAgent', { name: a.name })}
                          checked={selected.has(a.id)}
                          disabled={!!reason}
                          onChange={(e) => toggle(a.id, e.target.checked)}
                        />
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-medium whitespace-nowrap text-slate-900 dark:text-slate-100">{a.name}</p>
                        <p className="min-w-40 text-xs text-slate-500 dark:text-slate-400">
                          {a.online ? t('agentStatus.online') : t('agentStatus.offline')}
                          {reason && reason !== 'noRelease' ? ` · ${t(`updates.reason.${reason}`)}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-sm text-slate-700 dark:text-slate-300">{a.version || '?'}</td>
                      <td className="px-4 py-3 align-top">
                        <UpdateStateBadge agent={a} />
                        {a.updateState === 'failed' && a.updateError && <p className="mt-1 max-w-sm text-xs text-rose-600 dark:text-rose-400">{a.updateError}</p>}
                        {a.updateAt && a.targetVersion && <p className="mt-1 text-[11px] text-slate-400">{fmt.ago(a.updateAt, state.serverTime)}</p>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex justify-end gap-1">
                          {a.updateState === 'failed' && (
                            <Button size="sm" icon={RotateCcw} onClick={() => agentAction(a, 'retry')}>
                              {t('updates.retry')}
                            </Button>
                          )}
                          {active && a.updateState !== 'ready' && (
                            <Button size="sm" variant="ghost" icon={X} onClick={() => agentAction(a, 'cancel')}>
                              {t('updates.cancel')}
                            </Button>
                          )}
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
        open={confirmOpen}
        danger
        title={t('updates.confirmTitle', { v: version })}
        message={
          <div className="space-y-2">
            <p>{t('updates.confirmMsg', { n: chosen.length, names: chosen.map((a) => a.name).join(', ') })}</p>
            {chosenNote && <p className="whitespace-pre-line text-slate-600 dark:text-slate-300">{t('updates.confirmNoteLine', { note: chosenNote })}</p>}
            <p className="font-medium text-slate-800 dark:text-slate-100">{t('updates.confirmWarn')}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('updates.confirmNote')}</p>
          </div>
        }
        confirmLabel={t('updates.confirmBtn')}
        loading={busy}
        onConfirm={rollout}
        onCancel={() => setConfirmOpen(false)}
      />
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={t('updates.editNote', { v: editing?.version ?? '' })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" loading={savingNote} onClick={saveNote}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('updates.note')}>
          {(id) => <NoteBox id={id} autoFocus value={editing?.note ?? ''} onChange={(v) => setEditing((e) => ({ ...e, note: v }))} />}
        </Field>
      </Modal>
      <ConfirmDialog
        open={!!deleting}
        danger
        title={t('updates.deleteTitle', { v: deleting?.version ?? '' })}
        message={<div>{t('updates.deleteMsg')}</div>}
        confirmLabel={t('updates.deleteBtn')}
        onConfirm={removeRelease}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}
