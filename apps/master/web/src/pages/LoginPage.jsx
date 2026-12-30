import { useState } from 'react';
import { Loader2, LogIn, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { LanguageSwitch } from '../components/layout/LanguageSwitch.jsx';
import { Logo } from '../components/layout/Sidebar.jsx';
import { Button, Field, Input, PasswordInput } from '../components/ui/index.js';
import { useAuth } from '../hooks/useAuth.jsx';
import { useI18n } from '../i18n/index.jsx';

export function AuthLayout({ children, footer }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-white to-indigo-50 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/40">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-between">
          <Logo />
          <LanguageSwitch className="px-0" />
        </div>
        <div className="rounded-2xl bg-white p-8 shadow-xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">{children}</div>
        {footer && <p className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">{footer}</p>}
      </div>
    </div>
  );
}

export function AuthHeading({ title, description }) {
  return (
    <div>
      <h1 className="text-lg font-semibold text-slate-900 dark:text-white">{title}</h1>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>
    </div>
  );
}

function LoginForm() {
  const { t, errMsg } = useI18n();
  const { enter, message } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!username.trim() || !password) return setError(t('login.needBoth'));
    setBusy(true);
    try {
      enter(await api('/api/auth/login', { method: 'POST', body: { username, password } }));
    } catch (err) {
      setError(errMsg(err));
      setPassword('');
      setBusy(false);
    }
  }

  const change = (set) => (e) => {
    set(e.target.value);
    setError(null);
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <AuthHeading title={t('login.title')} description={t('login.desc')} />
      <Field label={t('login.username')}>
        {(id) => <Input id={id} value={username} autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} onChange={change(setUsername)} />}
      </Field>
      <Field label={t('login.password')} error={error ?? (message ? t(message) : null)}>
        {(id, invalid) => <PasswordInput id={id} invalid={invalid} value={password} autoComplete="current-password" onChange={change(setPassword)} />}
      </Field>
      <Button type="submit" variant="primary" size="lg" icon={LogIn} loading={busy} className="w-full">
        {t('login.submit')}
      </Button>
    </form>
  );
}

export function LoginPage() {
  const { t, errMsg } = useI18n();
  const { checking, error, needsSetup, reload } = useAuth();

  if (checking) {
    return (
      <AuthLayout>
        <div className="flex flex-col items-center gap-3 py-6 text-slate-500 dark:text-slate-400">
          <Loader2 className="size-6 animate-spin text-indigo-500" aria-hidden />
          <p className="text-sm">{t('login.connecting')}</p>
        </div>
      </AuthLayout>
    );
  }
  if (error || needsSetup) {
    return (
      <AuthLayout>
        <div className="space-y-5">
          <AuthHeading title={t(error ? 'login.failTitle' : 'login.setupTitle')} description={error ? errMsg(error) : t('login.setupDesc')} />
          {!error && (
            <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-xs text-slate-100 select-all dark:bg-black/40">npm run user:create -- admin</pre>
          )}
          <Button icon={RefreshCw} className="w-full" onClick={reload}>
            {t('login.retry')}
          </Button>
        </div>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout footer={t('login.footer')}>
      <LoginForm />
    </AuthLayout>
  );
}
