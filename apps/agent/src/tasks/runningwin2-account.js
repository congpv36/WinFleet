import { createRunningwin2Driver } from './runningwin2-driver.js';
import { locateRunningwin2 } from './runningwin2-locate.js';

const FORM_TIMEOUT_MS = 60_000;
const ACCOUNT_TIMEOUT_MS = 180_000;
const DAY_MS = 24 * 3600_000;

export function daysLeft(expiredAt, now = Date.now()) {
  const [y, mo, d, h = 0, mi = 0] = expiredAt.split(/[-\s:]/).map(Number);
  return Math.floor((new Date(y, mo - 1, d, h, mi).getTime() - now) / DAY_MS);
}

export const runningwin2Account = {
  type: 'app.runningwin2.account',
  needsDesktop: true,
  timeoutMs: FORM_TIMEOUT_MS + ACCOUNT_TIMEOUT_MS + 90_000,

  async run(params, ctx = {}) {
    const log = ctx.log ?? (() => {});
    const { username, password, dryRun = false } = params;
    const found = await (ctx.locateRunningwin2 ?? locateRunningwin2)();
    if (!found.path) return { status: 'needs_human', data: { username, dryRun, loggedIn: false }, error: found.error };

    const hide = (s) => String(s ?? '').split(password).join('***').split('\n')[0].slice(0, 300);
    const base = { username, dryRun, exePath: found.path, exeSource: found.source };
    const driver = ctx.runningwin2Driver ?? createRunningwin2Driver({ exePath: found.path });
    const startedAt = Date.now();
    const notIn = (status, error, extra = {}) => ({ status, data: { ...base, loggedIn: false, ...extra, durationMs: Date.now() - startedAt }, error });

    let launched = false;
    const work = async () => {
      if (await driver.isRunning()) return notIn('needs_human', 'RunningWin2 đang mở sẵn. Đóng RunningWin2 trên máy rồi giao lại job.');
      log('RunningWin2: đang mở app');
      launched = true;
      await driver.launch();
      const form = await driver.findLoginForm({ timeoutMs: FORM_TIMEOUT_MS });
      if (!form.found) return notIn('needs_human', form.message ? `RunningWin2 hiện hộp thoại: ${hide(form.message)}` : 'Không thấy màn hình đăng nhập RunningWin2.');
      if (dryRun) return { status: 'ok', data: { ...base, loginFormFound: true, loggedIn: false } };

      log(`RunningWin2: đăng nhập với username=${username}`);
      await driver.submitLogin(username, password);
      const o = await driver.waitForAccount({ timeoutMs: ACCOUNT_TIMEOUT_MS });
      if (o.kind === 'error') return notIn('fail', `Đăng nhập thất bại: ${hide(o.message)}`, { message: hide(o.message) });
      if (o.kind === 'dialog') return notIn('needs_human', `RunningWin2 hiện hộp thoại: ${hide(o.message)}`, { message: hide(o.message) });
      if (o.kind === 'closed') return notIn('fail', 'RunningWin2 tự đóng khi đang đăng nhập.');
      if (o.kind !== 'success') return notIn('fail', `Không đọc được thông tin tài khoản sau ${ACCOUNT_TIMEOUT_MS / 1000} giây.`);

      const { accountId, expiredAt, appVersion } = o.account;
      if (accountId.toLowerCase() !== username.toLowerCase()) return notIn('needs_human', `RunningWin2 đăng nhập bằng tài khoản khác: ${hide(accountId)}`, { accountId });
      return {
        status: 'ok',
        data: { ...base, loggedIn: true, accountId, expiredAt, daysLeft: daysLeft(expiredAt), appVersion, durationMs: Date.now() - startedAt },
      };
    };

    let result;
    try {
      result = await work();
    } catch (e) {
      result = notIn('fail', `Lỗi khi điều khiển RunningWin2: ${hide(e?.message ?? e)}`);
    }
    if (!launched) {
      driver.dispose();
      return result;
    }
    try {
      const c = await driver.close();
      result.data.closedClean = c.clean;
    } catch (e) {
      result.data.closedClean = false;
      log(`RunningWin2: lỗi khi đóng app: ${hide(e?.message)}`);
    }
    return result;
  },
};
