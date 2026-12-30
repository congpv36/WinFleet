import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, LockOpen, Plus, UserCog, Users } from 'lucide-react';
import { api } from '../api.js';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, Input, Menu, Modal, Select, SkeletonRows, useToast } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { CopyButton } from './EnrollDialog.jsx';

const TH = 'px-4 py-3 text-left text-xs font-medium text-slate-500 dark:text-slate-400';
const ROLES = ['admin', 'operator', 'viewer'];
const ROLE_TONE = { admin: 'blue', operator: 'green', viewer: 'gray' };

function RoleField({ value, onChange }) {
  const { t } = useI18n();
  return (
    <Field label={t('users.role')} hint={t(`users.roleDesc.${value}`)}>
      {(id) => (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`users.roles.${r}`)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function CreateDialog({ onClose, onCreated }) {
  const { t, errMsg } = useI18n();
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('operator');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy || !username.trim()) return;
    setBusy(true);
    try {
      onCreated(await api('/api/users', { method: 'POST', body: { username, role } }));
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('users.addTitle')}
      description={t('users.addDesc')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form="user-form" loading={busy} disabled={busy || !username.trim()}>
            {t('users.create')}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={submit} className="space-y-4">
        <Field label={t('login.username')} hint={t('users.usernameHint')} error={error}>
          {(id, invalid) => (
            <Input
              id={id}
              invalid={invalid}
              value={username}
              maxLength={32}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              data-autofocus
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        <RoleField value={role} onChange={setRole} />
      </form>
    </Modal>
  );
}

function RoleDialog({ user, onClose, onSave, busy }) {
  const { t } = useI18n();
  const [role, setRole] = useState(user.role);
  return (
    <Modal
      open
      onClose={onClose}
      title={t('users.roleTitle', { name: user.username })}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={busy || role === user.role} onClick={() => onSave(role)}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <RoleField value={role} onChange={setRole} />
    </Modal>
  );
}

function PasswordDialog({ result, onClose }) {
  const { t } = useI18n();
  return (
    <Modal open onClose={onClose} title={t('users.tempTitle', { name: result.user.username })} description={t('users.tempDesc')} footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      <div className="flex items-center gap-3">
        <pre data-testid="temp-password" className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 font-mono text-base font-semibold break-all whitespace-pre-wrap select-all dark:border-white/10 dark:bg-white/5">
          {result.password}
        </pre>
        <CopyButton text={result.password} />
      </div>
    </Modal>
  );
}

export function UsersPage() {
  const { t, fmt, errMsg } = useI18n();
  const { user: me } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setDialog(null), []);

  const load = useCallback(async () => {
    try {
      setRows(await api('/api/users'));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function act(run, done) {
    setBusy(true);
    try {
      const r = await run();
      done(r);
      load();
    } catch (e) {
      toast.error(t('users.fail'), { description: errMsg(e) });
      close();
    } finally {
      setBusy(false);
    }
  }
  const save = (u, change, message) =>
    act(
      () => api(`/api/users/${u.id}`, { method: 'PUT', body: change }),
      () => {
        toast.success(message);
        close();
      },
    );
  const reset = (u) =>
    act(
      () => api(`/api/users/${u.id}/reset-password`, { method: 'POST', body: {} }),
      (result) => setDialog({ kind: 'password', result }),
    );

  const menu = (u) => [
    { icon: UserCog, label: t('users.changeRole'), onSelect: () => setDialog({ kind: 'role', user: u }) },
    { icon: KeyRound, label: t('users.reset'), hint: t('users.resetHint'), onSelect: () => setDialog({ kind: 'reset', user: u }) },
    { separator: true },
    u.disabled
      ? { icon: LockOpen, label: t('users.enable'), onSelect: () => save(u, { disabled: false }, t('users.enabled', { name: u.username })) }
      : { icon: Lock, label: t('users.disable'), hint: t('users.disableHint'), danger: true, onSelect: () => setDialog({ kind: 'disable', user: u }) },
  ];

  return (
    <>
      <PageHeader
        title={t('users.title')}
        description={t('users.desc')}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setDialog({ kind: 'create' })}>
            {t('users.add')}
          </Button>
        }
      />
      <Card>
        {error ? (
          <p className="p-5 text-sm text-rose-600 dark:text-rose-400">{errMsg(error)}</p>
        ) : !rows ? (
          <SkeletonRows rows={3} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Users} title={t('users.empty')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className={TH}>{t('login.username')}</th>
                  <th className={TH}>{t('users.role')}</th>
                  <th className={TH}>{t('users.colStatus')}</th>
                  <th className={TH}>{t('users.colLastLogin')}</th>
                  <th className={TH}>
                    <span className="sr-only">{t('agents.colActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((u) => (
                  <tr key={u.id} className={u.disabled ? 'opacity-60' : undefined}>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {u.username}
                      {u.id === me.id && <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">{t('users.you')}</span>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={ROLE_TONE[u.role]}>{t(`users.roles.${u.role}`)}</Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {t(u.disabled ? 'users.stDisabled' : u.mustChangePassword ? 'users.stTemp' : 'users.stActive')}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">{u.lastLoginAt ? fmt.dateTime(u.lastLoginAt) : '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex min-h-8 justify-end">{u.id !== me.id && <Menu label={t('users.actions', { name: u.username })} items={menu(u)} />}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card className="mt-6">
        <CardHeader title={t('users.rolesTitle')} />
        <dl className="grid gap-4 p-5 sm:grid-cols-3">
          {ROLES.map((r) => (
            <div key={r}>
              <dt>
                <Badge tone={ROLE_TONE[r]}>{t(`users.roles.${r}`)}</Badge>
              </dt>
              <dd className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{t(`users.roleDesc.${r}`)}</dd>
            </div>
          ))}
        </dl>
      </Card>

      {dialog?.kind === 'create' && (
        <CreateDialog
          onClose={close}
          onCreated={(result) => {
            setDialog({ kind: 'password', result });
            load();
          }}
        />
      )}
      {dialog?.kind === 'role' && (
        <RoleDialog user={dialog.user} busy={busy} onClose={close} onSave={(role) => save(dialog.user, { role }, t('users.roleSaved', { name: dialog.user.username }))} />
      )}
      {dialog?.kind === 'password' && <PasswordDialog result={dialog.result} onClose={close} />}
      <ConfirmDialog
        open={['disable', 'reset'].includes(dialog?.kind)}
        danger={dialog?.kind === 'disable'}
        loading={busy}
        title={t(dialog?.kind === 'disable' ? 'users.disableTitle' : 'users.resetTitle')}
        message={dialog?.user ? t(dialog.kind === 'disable' ? 'users.disableMsg' : 'users.resetMsg', { name: dialog.user.username }) : ''}
        confirmLabel={t(dialog?.kind === 'disable' ? 'users.disable' : 'users.reset')}
        onConfirm={() => (dialog.kind === 'disable' ? save(dialog.user, { disabled: true }, t('users.disabled', { name: dialog.user.username })) : reset(dialog.user))}
        onCancel={close}
      />
    </>
  );
}
