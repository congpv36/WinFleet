import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { checkToken } from '../api.js';
import { LanguageSwitch } from '../components/layout/LanguageSwitch.jsx';
import { Logo } from '../components/layout/Sidebar.jsx';
import { Button, Field, PasswordInput } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';

export function LoginPage({ onLogin, checking, message }) {
  const { t, errMsg } = useI18n();
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const shown = error ?? (message ? t(message) : null);

  async function submit(e) {
    e.preventDefault();
    const v = value.trim();
    if (!v) return setError(t('login.needToken'));
    setBusy(true);
    try {
      await checkToken(v);
      onLogin(v);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-50 via-white to-indigo-50 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/40">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-between">
          <Logo />
          <LanguageSwitch className="px-0" />
        </div>
        <div className="rounded-2xl bg-white p-8 shadow-xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800">
          {checking ? (
            <div className="flex flex-col items-center gap-3 py-6 text-slate-500 dark:text-slate-400">
              <Loader2 className="size-6 animate-spin text-indigo-500" aria-hidden />
              <p className="text-sm">{t('login.connecting')}</p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-5">
              <div>
                <h1 className="text-lg font-semibold text-slate-900 dark:text-white">{t('login.title')}</h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{t('login.desc')}</p>
              </div>
              <Field label={t('login.token')} error={shown}>
                {(id, invalid) => (
                  <PasswordInput
                    id={id}
                    invalid={invalid}
                    value={value}
                    autoFocus
                    autoComplete="off"
                    placeholder="••••••••"
                    onChange={(e) => {
                      setValue(e.target.value);
                      setError(null);
                    }}
                  />
                )}
              </Field>
              <Button type="submit" variant="primary" size="lg" icon={KeyRound} loading={busy} className="w-full">
                {t('login.submit')}
              </Button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-slate-400 dark:text-slate-500">{t('login.footer')}</p>
      </div>
    </div>
  );
}
