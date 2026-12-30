import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { Button, Field, PasswordInput } from './ui/index.js';

const EMPTY = { current: '', next: '', repeat: '' };

export function PasswordForm({ onDone }) {
  const { t, errMsg } = useI18n();
  const { user, enter } = useAuth();
  const [v, setV] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => {
    setV((x) => ({ ...x, [k]: e.target.value }));
    setError(null);
  };

  async function submit(e) {
    e.preventDefault();
    if (!v.current) return setError(['current', t('account.needCurrent')]);
    if (v.next.length < 12) return setError(['next', t('account.tooShort')]);
    if (v.next !== v.repeat) return setError(['repeat', t('account.mismatch')]);
    setBusy(true);
    try {
      const r = await api('/api/auth/password', { method: 'POST', body: { current: v.current, next: v.next } });
      setV(EMPTY);
      enter(r);
      onDone?.();
    } catch (err) {
      setError([['wrong_password', 'too_many_attempts'].includes(err.code) ? 'current' : 'next', errMsg(err)]);
    } finally {
      setBusy(false);
    }
  }

  const field = (k, label, hint) => (
    <Field label={label} hint={hint} error={error?.[0] === k ? error[1] : null}>
      {(id, invalid) => <PasswordInput id={id} invalid={invalid} value={v[k]} onChange={set(k)} autoComplete={k === 'current' ? 'current-password' : 'new-password'} />}
    </Field>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      {field('current', t(user.mustChangePassword ? 'account.temporary' : 'account.current'))}
      {field('next', t('account.next'), t('account.nextHint'))}
      {field('repeat', t('account.repeat'))}
      <Button type="submit" variant="primary" icon={KeyRound} loading={busy}>
        {t('account.change')}
      </Button>
    </form>
  );
}
