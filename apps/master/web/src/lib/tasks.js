export const LOGIN_TASKS = {
  'app.playwin.login': { saveKey: 'opshub_playwin_login' },
  'web.viva88.credit': { saveKey: 'opshub_viva88_login' },
};
export const isLoginTask = (type) => !!LOGIN_TASKS[type];

export function loadSavedLogin(type) {
  if (!LOGIN_TASKS[type]) return null;
  try {
    const v = JSON.parse(localStorage.getItem(LOGIN_TASKS[type].saveKey) ?? 'null');
    return v && typeof v.username === 'string' && typeof v.password === 'string' ? v : null;
  } catch {
    return null;
  }
}
export function saveLogin(type, username, password) {
  if (LOGIN_TASKS[type]) localStorage.setItem(LOGIN_TASKS[type].saveKey, JSON.stringify({ username, password }));
}
export function forgetLogin(type) {
  if (LOGIN_TASKS[type]) localStorage.removeItem(LOGIN_TASKS[type].saveKey);
}
export const hasAnySavedLogin = () => Object.keys(LOGIN_TASKS).some((t) => loadSavedLogin(t));

let seq = 0;
export function makeStep(type, { username = '' } = {}) {
  const step = { key: ++seq, type, username, password: '' };
  const saved = loadSavedLogin(type);
  if (saved) {
    if (!step.username) step.username = saved.username;
    if (step.username === saved.username) step.password = saved.password;
  }
  return step;
}

export function stepParams(step, withPassword) {
  if (!isLoginTask(step.type)) return {};
  return withPassword ? { username: step.username.trim(), password: step.password } : { username: step.username.trim() };
}

export function resultSummary(job, t, fmt) {
  if (job.error) return job.error;
  const r = job.result;
  if (!r) return null;
  if (Array.isArray(r.adapters)) return t('result.nics', { n: r.adapters.length });
  if (isLoginTask(job.type)) {
    if (r.dryRun) return t(r.loginFormFound ? 'result.dryForm' : 'result.dryNoForm');
    if (job.type === 'web.viva88.credit' && r.loggedIn) {
      return (
        t('result.viva', { user: r.username, cur: r.currency ?? '', credit: fmt.num(r.creditRemaining), balance: fmt.num(r.balance) }) +
        (r.loggedOut ? t('result.loggedOut') : '')
      );
    }
    if (r.loggedIn) return t('result.loggedIn', { user: r.username });
  }
  return t('result.has');
}
