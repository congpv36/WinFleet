import { Activity, ClipboardList, Download, History, LayoutDashboard, LogOut, Moon, Send, Server, Settings, Sun, X } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { useI18n } from '../../i18n/index.jsx';
import { LanguageSwitch } from './LanguageSwitch.jsx';

export const NAV = [
  { path: '/', key: 'nav.overview', icon: LayoutDashboard },
  { path: '/agents', key: 'nav.agents', icon: Server },
  { path: '/dispatch', key: 'nav.dispatch', icon: Send },
  { path: '/jobs', key: 'nav.jobs', icon: History },
  { path: '/updates', key: 'nav.updates', icon: Download },
  { path: '/audit', key: 'nav.audit', icon: ClipboardList },
  { path: '/settings', key: 'nav.settings', icon: Settings },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
        <Activity className="size-4.5" aria-hidden />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">WinFleet</p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">Master</p>
      </div>
    </div>
  );
}

/** Thanh bên: menu, trạng thái kết nối, nút sáng/tối, đăng xuất. onClose: chỉ có khi hiện dạng ngăn kéo (màn hình hẹp). */
export function Sidebar({ path, navigate, counts, connected, connText, theme, onToggleTheme, onLogout, onClose }) {
  const { t } = useI18n();
  return (
    <nav className="flex h-full flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" aria-label={t('nav.main')}>
      <div className="flex h-16 items-center justify-between px-5">
        <Logo />
        {onClose && (
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={t('nav.closeMenu')}>
            <X className="size-5" aria-hidden />
          </button>
        )}
      </div>
      <ul className="flex-1 space-y-1 px-3 py-2">
        {NAV.map(({ path: p, key, icon: Icon }) => {
          const active = path === p;
          const count = counts?.[p];
          return (
            <li key={p}>
              <a
                href={`#${p}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(p);
                  onClose?.();
                }}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100',
                )}
              >
                <Icon className={cx('size-4.5', active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 group-hover:text-slate-500')} aria-hidden />
                <span className="flex-1">{t(key)}</span>
                {count ? (
                  <span
                    className={cx(
                      'rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums',
                      active ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>
      <div className="space-y-1 border-t border-slate-200 p-3 dark:border-slate-800">
        <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500 dark:text-slate-400" title={connText}>
          <span className={cx('size-2 shrink-0 rounded-full', connected ? 'bg-emerald-500' : 'bg-rose-500')} aria-hidden />
          <span className="truncate">{connText}</span>
        </div>
        <LanguageSwitch />
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          {theme === 'dark' ? <Sun className="size-4.5" aria-hidden /> : <Moon className="size-4.5" aria-hidden />}
          {t(theme === 'dark' ? 'sidebar.themeLight' : 'sidebar.themeDark')}
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <LogOut className="size-4.5" aria-hidden />
          {t('sidebar.logout')}
        </button>
      </div>
    </nav>
  );
}
