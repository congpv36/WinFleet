import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FileSpreadsheet, Plus, RefreshCw, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, Input, Modal, Select, SkeletonRows, useToast } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { cx } from '../lib/cx.js';
import { CopyButton } from './EnrollDialog.jsx';

const sheetUrl = (s) => `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}/edit#gid=${s.sheetId}`;

function columnName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

function KeyUpload({ account, onSaved }) {
  const { t, errMsg } = useI18n();
  const toast = useToast();
  const input = useRef(null);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save(key) {
    setBusy(true);
    try {
      await api('/api/sources/account', { method: 'PUT', body: { key } });
      toast.success(t('sources.keySaved'));
      onSaved();
    } catch (e) {
      toast.error(t('sources.keyFail'), { description: errMsg(e) });
    }
    setBusy(false);
    setPending(null);
  }

  async function pick(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let key = null;
    try {
      if (file.size <= 50_000) key = JSON.parse(await file.text());
    } catch {
      key = null;
    }
    if (key?.type !== 'service_account' || typeof key.client_email !== 'string') {
      toast.error(t('sources.keyFail'), { description: t('errors.google_key_invalid') });
    } else if (account.email && account.email !== key.client_email) setPending(key);
    else save(key);
  }

  return (
    <>
      <input ref={input} type="file" accept=".json,application/json" className="hidden" aria-label={t('sources.uploadKey')} onChange={pick} />
      <Button size="sm" icon={Upload} variant={account.email ? undefined : 'primary'} loading={busy} disabled={busy} onClick={() => input.current.click()}>
        {t(account.email ? 'sources.replaceKey' : 'sources.uploadKey')}
      </Button>
      <ConfirmDialog
        open={!!pending}
        loading={busy}
        title={t('sources.replaceTitle')}
        message={pending ? t('sources.replaceMsg', { from: account.email, to: pending.client_email }) : ''}
        confirmLabel={t('sources.replaceKey')}
        onConfirm={() => save(pending)}
        onCancel={() => setPending(null)}
      />
    </>
  );
}

function AccountCard({ account, onSaved }) {
  const { t } = useI18n();
  if (account.email) {
    return (
      <Card>
        <CardHeader title={t('sources.account')} description={t('sources.accountDesc')} actions={<Badge tone="green">{t('sources.ready')}</Badge>} />
        <div className="flex flex-wrap items-center gap-3 p-5">
          <code className="min-w-0 rounded-lg bg-slate-100 px-3 py-1.5 font-mono text-xs break-all select-all dark:bg-slate-800">{account.email}</code>
          <CopyButton text={account.email} />
          <KeyUpload account={account} onSaved={onSaved} />
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader title={t('sources.account')} description={t(`errors.${account.error}`)} actions={<Badge tone="amber">{t('sources.notReady')}</Badge>} />
      <div className="space-y-3 p-5 text-sm text-slate-600 dark:text-slate-400">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>{t('sources.step1')}</li>
          <li>{t('sources.step2')}</li>
          <li>{t('sources.step3')}</li>
        </ol>
        <KeyUpload account={account} onSaved={onSaved} />
        <p>{t('sources.keySecret')}</p>
      </div>
    </Card>
  );
}

function AddDialog({ onClose, onAdded }) {
  const { t, errMsg } = useI18n();
  const [url, setUrl] = useState('');
  const [info, setInfo] = useState(null);
  const [sheetId, setSheetId] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      if (info) return onAdded(await api('/api/sources', { method: 'POST', body: { url, sheetId } }));
      const r = await api('/api/sources/inspect', { method: 'POST', body: { url } });
      setInfo(r);
      setSheetId(r.selected);
    } catch (err) {
      setError(errMsg(err));
    }
    setBusy(false);
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('sources.add')}
      description={t('sources.addDesc')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="source-form" loading={busy} disabled={busy || !url.trim() || (!!info && sheetId === null)}>
            {t(info ? 'sources.addTab' : 'sources.check')}
          </Button>
        </>
      }
    >
      <form id="source-form" onSubmit={submit} className="space-y-4">
        <Field label={t('sources.link')} error={error}>
          {(id, invalid) => (
            <Input
              id={id}
              invalid={invalid}
              value={url}
              disabled={busy}
              placeholder="https://docs.google.com/spreadsheets/d/..."
              autoComplete="off"
              spellCheck={false}
              data-autofocus
              onChange={(e) => {
                setUrl(e.target.value);
                setInfo(null);
                setError(null);
              }}
            />
          )}
        </Field>
        {info && (
          <>
            <p className="text-sm text-emerald-700 dark:text-emerald-400" role="status">
              {t('sources.connected', { name: info.title })}
            </p>
            <Field label={t('sources.tab')}>
              {(id) => (
                <Select id={id} value={sheetId ?? ''} disabled={busy} onChange={(e) => setSheetId(Number(e.target.value))}>
                  {info.tabs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </>
        )}
      </form>
    </Modal>
  );
}

function Preview({ rows }) {
  const { t } = useI18n();
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  if (!width) return <EmptyState icon={FileSpreadsheet} title={t('sources.noRows')} />;
  const columns = Array.from({ length: width }, (_, i) => i);
  const head = 'sticky top-0 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400';
  return (
    <div className="max-h-[32rem] overflow-auto" tabIndex={0} role="region" aria-label={t('sources.preview')}>
      <table className="min-w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={head} />
            {columns.map((c) => (
              <th key={c} className={cx(head, 'text-left')}>
                {columnName(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
              <th className="bg-slate-50 px-3 py-1.5 text-right font-normal text-slate-400 tabular-nums dark:bg-slate-800 dark:text-slate-500">{i + 1}</th>
              {columns.map((c) => (
                <td key={c} className="max-w-64 border-l border-slate-100 px-3 py-1.5 align-top break-words whitespace-pre-line text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  {r[c] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SourceCard({ source, onChanged, onRemove }) {
  const { t, fmt, errMsg } = useI18n();
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api(`/api/sources/${source.id}`).then(
      (r) => alive && setRows(r.rows),
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [source.id]);

  async function sync() {
    setBusy(true);
    try {
      const r = await api(`/api/sources/${source.id}/sync`, { method: 'POST', body: {} });
      setRows(r.source.rows);
      setError(null);
      toast.success(t(r.changed ? 'sources.syncedChanged' : 'sources.syncedSame'));
    } catch (e) {
      toast.error(t('sources.syncFail'), { description: errMsg(e) });
    }
    setBusy(false);
    onChanged();
  }

  return (
    <Card>
      <CardHeader
        title={`${source.title} / ${source.sheetTitle}`}
        description={t('sources.synced', { time: fmt.dateTime(source.syncedAt), n: source.rowCount })}
        actions={
          <>
            <a
              href={sheetUrl(source)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              {t('sources.open')}
            </a>
            <Button size="sm" icon={RefreshCw} loading={busy} disabled={busy} onClick={sync}>
              {t('sources.sync')}
            </Button>
            <Button size="sm" icon={Trash2} disabled={busy} onClick={onRemove}>
              {t('sources.remove')}
            </Button>
          </>
        }
      />
      {source.lastError && (
        <p className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300" role="alert">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('sources.stale', { time: fmt.dateTime(source.lastErrorAt), error: t(`errors.${source.lastError}`) })}
        </p>
      )}
      {error ? <p className="p-5 text-sm text-rose-600 dark:text-rose-400">{errMsg(error)}</p> : rows ? <Preview rows={rows} /> : <SkeletonRows rows={3} />}
    </Card>
  );
}

export function SourcesPage() {
  const { t, errMsg } = useI18n();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const closeAdd = useCallback(() => setAdding(false), []);

  const load = useCallback(async () => {
    try {
      setData(await api('/api/sources'));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function remove() {
    setBusy(true);
    try {
      await api(`/api/sources/${removing.id}`, { method: 'DELETE' });
      toast.success(t('sources.removed'));
    } catch (e) {
      toast.error(t('sources.removeFail'), { description: errMsg(e) });
    }
    setBusy(false);
    setRemoving(null);
    load();
  }

  const add = (
    <Button variant="primary" icon={Plus} disabled={!data?.account.email} onClick={() => setAdding(true)}>
      {t('sources.add')}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={t('sources.title')}
        description={t('sources.desc')}
        actions={
          <>
            <Button icon={RefreshCw} onClick={load}>
              {t('sources.reload')}
            </Button>
            {add}
          </>
        }
      />
      {error ? (
        <Card>
          <p className="p-5 text-sm text-rose-600 dark:text-rose-400">{errMsg(error)}</p>
        </Card>
      ) : !data ? (
        <Card>
          <SkeletonRows rows={3} />
        </Card>
      ) : (
        <div className="space-y-6">
          <AccountCard account={data.account} onSaved={load} />
          {data.sources.length === 0 ? (
            <Card>
              <EmptyState icon={FileSpreadsheet} title={t('sources.empty')} description={t('sources.emptyDesc')} />
            </Card>
          ) : (
            data.sources.map((s) => <SourceCard key={s.id} source={s} onChanged={load} onRemove={() => setRemoving(s)} />)
          )}
        </div>
      )}
      {adding && (
        <AddDialog
          onClose={closeAdd}
          onAdded={() => {
            setAdding(false);
            toast.success(t('sources.added'));
            load();
          }}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        danger
        loading={busy}
        title={t('sources.removeTitle')}
        message={removing ? t('sources.removeMsg', { name: `${removing.title} / ${removing.sheetTitle}` }) : ''}
        confirmLabel={t('sources.remove')}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}
