import { Check, Languages, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import { PasswordForm } from '../components/PasswordForm.jsx';
import { Card, CardHeader, useToast } from '../components/ui/index.js';
import { LANGS, useI18n } from '../i18n/index.jsx';
import { cx } from '../lib/cx.js';

function OptionCard({ selected, onSelect, icon: Icon, title, description, lang }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      lang={lang}
      onClick={onSelect}
      className={cx(
        'relative flex w-full items-start gap-3 rounded-xl p-4 text-left ring-1 transition',
        selected
          ? 'bg-indigo-50 ring-2 ring-indigo-500 dark:bg-indigo-500/10'
          : 'bg-white ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-700 dark:hover:bg-slate-800/60',
      )}
    >
      <span
        className={cx(
          'flex size-9 shrink-0 items-center justify-center rounded-lg',
          selected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
        )}
      >
        <Icon className="size-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-slate-900 dark:text-slate-100">{title}</span>
        {description && <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{description}</span>}
      </span>
      {selected && <Check className="size-4.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden />}
    </button>
  );
}

export function SettingsPage({ themeMode, setThemeMode }) {
  const { t, lang, setLang } = useI18n();
  const toast = useToast();
  const LANG_DESC = { vi: 'Vietnamese', en: 'Tiếng Anh' };
  const THEMES = [
    { mode: 'light', icon: Sun, title: t('settings.light'), description: t('settings.lightDesc') },
    { mode: 'dark', icon: Moon, title: t('settings.dark'), description: t('settings.darkDesc') },
    { mode: 'system', icon: Monitor, title: t('settings.system'), description: t('settings.systemDesc') },
  ];
  return (
    <>
      <PageHeader title={t('settings.title')} description={t('settings.desc')} />
      <div className="grid max-w-3xl gap-6">
        <Card>
          <CardHeader title={t('settings.language')} description={t('settings.languageDesc')} />
          <div className="grid gap-3 p-5 sm:grid-cols-2" role="radiogroup" aria-label={t('settings.language')}>
            {LANGS.map((l) => (
              <OptionCard key={l.code} lang={l.code} selected={lang === l.code} onSelect={() => setLang(l.code)} icon={Languages} title={l.label} description={LANG_DESC[l.code]} />
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('settings.theme')} description={t('settings.themeDesc')} />
          <div className="grid gap-3 p-5 sm:grid-cols-3" role="radiogroup" aria-label={t('settings.theme')}>
            {THEMES.map((x) => (
              <OptionCard key={x.mode} selected={themeMode === x.mode} onSelect={() => setThemeMode(x.mode)} icon={x.icon} title={x.title} description={x.description} />
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title={t('account.title')} description={t('account.desc')} />
          <div className="max-w-sm p-5">
            <PasswordForm onDone={() => toast.success(t('account.changed'))} />
          </div>
        </Card>
        <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <Palette className="size-4" aria-hidden />
          {t('settings.note')}
        </p>
      </div>
    </>
  );
}
