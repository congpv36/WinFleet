// Nút chuyển ngôn ngữ dạng hai nút liền (VI | EN).
import { Languages } from 'lucide-react';
import { LANGS, useI18n } from '../../i18n/index.jsx';
import { cx } from '../../lib/cx.js';

export function LanguageSwitch({ className }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={cx('flex items-center gap-3 px-3 py-1.5', className)}>
      <Languages className="size-4.5 shrink-0 text-slate-400" aria-hidden />
      <div className="inline-flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800" role="radiogroup" aria-label={t('sidebar.language')}>
        {LANGS.map((l) => {
          const on = l.code === lang;
          return (
            <button
              key={l.code}
              type="button"
              role="radio"
              aria-checked={on}
              lang={l.code}
              title={l.label}
              onClick={() => setLang(l.code)}
              className={cx(
                'rounded-md px-2.5 py-1 text-xs font-semibold transition',
                on ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-600 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200',
              )}
            >
              {l.short}
            </button>
          );
        })}
      </div>
    </div>
  );
}
