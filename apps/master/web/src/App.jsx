import { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { getToken, setToken, setUnauthorizedHandler, tryDevLogin } from './api.js';
import { ConnectionBanner } from './components/layout/ConnectionBanner.jsx';
import { Logo, NAV, Sidebar } from './components/layout/Sidebar.jsx';
import { ToastProvider } from './components/ui/index.js';
import { I18nProvider, useI18n } from './i18n/index.jsx';
import { useHashRoute } from './hooks/useHashRoute.js';
import { useMasterState } from './hooks/useMasterState.js';
import { useTheme } from './hooks/useTheme.js';
import { ACTIVE_STATUSES } from './lib/labels.js';
import { AgentsPage } from './pages/AgentsPage.jsx';
import { AuditPage } from './pages/AuditPage.jsx';
import { DispatchPage, emptyDraft, scheduleDraft } from './pages/DispatchPage.jsx';
import { JobDetailDrawer } from './pages/JobDetailDrawer.jsx';
import { JobsPage } from './pages/JobsPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OverviewPage } from './pages/OverviewPage.jsx';
import { SchedulesPage } from './pages/SchedulesPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { UpdatesPage } from './pages/UpdatesPage.jsx';

function Shell({ onLogout, theme, themeMode, setThemeMode, toggleTheme }) {
  const { t } = useI18n();
  const [route, navigate] = useHashRoute();
  const { state, error, refresh } = useMasterState(true);
  const [draft, setDraft] = useState(emptyDraft);
  const [jobId, setJobId] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const key = NAV.find((n) => n.path === route.path)?.key ?? 'nav.overview';
    document.title = `${t(key)} · WinFleet Master`;
  }, [route.path, t]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const online = state?.agents.filter((a) => a.online && !a.revoked).length ?? 0;
  const total = state?.agents.filter((a) => !a.revoked).length ?? 0;
  const activeJobs = state?.jobs.filter((j) => ACTIVE_STATUSES.includes(j.status)).length ?? 0;
  const connected = !!state && !error;
  const connText = !state ? t('sidebar.connecting') : error ? t('sidebar.disconnected') : t('sidebar.connected', { online, total });
  const openJob = useCallback((id) => setJobId(id), []);

  const props = { state, route, navigate, refresh, openJob };
  let page;
  switch (route.path) {
    case '/agents':
      page = <AgentsPage {...props} />;
      break;
    case '/dispatch':
      page = <DispatchPage {...props} draft={draft} setDraft={setDraft} />;
      break;
    case '/schedules':
      page = (
        <SchedulesPage
          {...props}
          editSchedule={(s) => {
            setDraft(scheduleDraft(s));
            navigate('/dispatch');
          }}
          newSchedule={() => {
            setDraft((d) => ({ ...(d.scheduleId ? emptyDraft() : d), mode: 'schedule' }));
            navigate('/dispatch');
          }}
        />
      );
      break;
    case '/jobs':
      page = <JobsPage {...props} />;
      break;
    case '/updates':
      page = <UpdatesPage {...props} />;
      break;
    case '/audit':
      page = <AuditPage {...props} />;
      break;
    case '/settings':
      page = <SettingsPage themeMode={themeMode} setThemeMode={setThemeMode} />;
      break;
    default:
      page = <OverviewPage {...props} />;
  }

  const sidebarProps = {
    path: NAV.some((n) => n.path === route.path) ? route.path : '/',
    navigate,
    counts: { '/agents': state ? `${online}/${total}` : null, '/jobs': activeJobs || null },
    connected,
    connText,
    theme,
    onToggleTheme: toggleTheme,
    onLogout,
  };

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar {...sidebarProps} />
      </aside>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-900/50" onClick={() => setMenuOpen(false)} aria-hidden />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-xl">
            <Sidebar {...sidebarProps} onClose={() => setMenuOpen(false)} />
          </div>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/90">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          aria-label={t('nav.openMenu')}
        >
          <Menu className="size-5" aria-hidden />
        </button>
        <Logo />
      </header>
      <ConnectionBanner error={error} />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{page}</main>
      <JobDetailDrawer jobId={jobId} state={state} onClose={() => setJobId(null)} />
    </div>
  );
}

export default function App() {
  const { theme, mode, setMode, toggle } = useTheme();
  const [token, setTok] = useState(getToken);
  const [checking, setChecking] = useState(!getToken());
  const [message, setMessage] = useState(null);

  const login = useCallback((t) => {
    setToken(t);
    setMessage(null);
    setTok(t);
  }, []);
  const logout = useCallback((msg) => {
    setToken('');
    setTok('');
    setMessage(typeof msg === 'string' ? msg : null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => logout('login.expired'));
  }, [logout]);

  useEffect(() => {
    if (getToken()) return;
    tryDevLogin().then((t) => {
      if (t) login(t);
      setChecking(false);
    });
  }, [login]);

  return (
    <I18nProvider>
      <ToastProvider>
        {token ? (
          <Shell onLogout={() => logout()} theme={theme} themeMode={mode} setThemeMode={setMode} toggleTheme={toggle} />
        ) : (
          <LoginPage key={message ?? ''} onLogin={login} checking={checking} message={message} />
        )}
      </ToastProvider>
    </I18nProvider>
  );
}
