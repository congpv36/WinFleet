// Tác vụ có ô username/password, lưu username/password trên trình duyệt, tóm tắt kết quả job.
// Giao diện không còn ô "Chạy thử": job giao từ giao diện luôn chạy thật (agent/API vẫn hỗ trợ dryRun).

/** Tác vụ có ô username/password. saveKey: khóa localStorage (giữ như giao diện cũ). */
export const LOGIN_TASKS = {
  'app.playwin.login': { saveKey: 'opshub_playwin_login' },
  'web.viva88.credit': { saveKey: 'opshub_viva88_login' },
};
export const isLoginTask = (type) => !!LOGIN_TASKS[type];

// "Lưu username/password": lưu trong localStorage của TRÌNH DUYỆT này (không gửi lên Master để lưu).
// localStorage là chữ thường: ai dùng được hồ sơ trình duyệt này đều đọc được.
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
/** Một việc trong bản nháp đợt việc. Tự điền username/password đã lưu (nếu ô còn trống hoặc cùng username). */
export function makeStep(type, { username = '' } = {}) {
  const step = { key: ++seq, type, username, password: '' };
  const saved = loadSavedLogin(type);
  if (saved) {
    if (!step.username) step.username = saved.username;
    if (step.username === saved.username) step.password = saved.password;
  }
  return step;
}

/** Tham số gửi lên Master cho một việc. withPassword=false khi lưu mẫu. */
export function stepParams(step, withPassword) {
  if (!isLoginTask(step.type)) return {};
  return withPassword ? { username: step.username.trim(), password: step.password } : { username: step.username.trim() };
}

/** Tóm tắt kết quả job thành một dòng chữ (lỗi từ agent giữ nguyên văn). */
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
