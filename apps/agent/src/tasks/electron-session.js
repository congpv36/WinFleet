import { createElectronDriver } from './electron-driver.js';

const LAUNCH_TIMEOUT_MS = 30_000;
const READY_TIMEOUT_MS = 20_000;
const OUTCOME_TIMEOUT_MS = 20_000;
const MAIN_SCREEN_TIMEOUT_MS = 90_000;

export const SESSION_TIMEOUT_MS = LAUNCH_TIMEOUT_MS + READY_TIMEOUT_MS + OUTCOME_TIMEOUT_MS + MAIN_SCREEN_TIMEOUT_MS + 40_000;

export async function withElectronApp(spec, params, ctx, { work } = {}) {
  const { id, name, locate } = spec;
  const log = ctx.log ?? (() => {});
  const { username, password, dryRun = false } = params;
  const startedAt = Date.now();
  const found = ctx[`${id}Exe`]
    ? { path: ctx[`${id}Exe`], source: 'config', version: null, others: [] }
    : await (ctx[`${id}Locate`] ?? locate)();
  if (spec.reported) ctx.onAppsFound?.({ [id]: found });
  if (!found.path) return { status: 'needs_human', data: { username, dryRun, loggedIn: false }, error: found.error };

  const driver = ctx[`${id}Driver`] ?? createElectronDriver({ exePath: found.path, name });
  const base = { username, dryRun, exePath: found.path, exeSource: found.source };
  const hide = (s) =>
    String(s ?? '')
      .split(password)
      .join('***')
      .replace(/\x1b\[[0-9;]*m/g, '')
      .split('\n')[0]
      .slice(0, 300);

  let app = null;
  let opened = false;
  let closeAfter = false;
  try {
    const current = await driver.find();
    if (current.running && !current.endpoint) {
      return {
        status: 'needs_human',
        data: { ...base, loggedIn: false, wasRunning: true },
        error: `${name} đang mở nhưng không có cổng điều khiển (bản cũ). Cập nhật ${name} rồi mở lại app.`,
      };
    }
    base.wasRunning = current.running;
    if (current.running) {
      log(`${name}: app đang mở, nối vào`);
      app = await driver.attach(current.endpoint, { timeoutMs: LAUNCH_TIMEOUT_MS });
    } else {
      log(`${name}: đang mở app`);
      app = await driver.launch({ timeoutMs: LAUNCH_TIMEOUT_MS });
      opened = true;
      closeAfter = true;
    }

    const ready = await app.waitForReady({ timeoutMs: READY_TIMEOUT_MS });
    if (ready === 'unknown') {
      return {
        status: 'needs_human',
        data: { ...base, loggedIn: false },
        error: `${name} không ở màn hình đăng nhập và cũng chưa vào giao diện chính. Kiểm tra app trên máy.`,
      };
    }
    if (dryRun) {
      return { status: 'ok', data: { ...base, loginFormFound: ready === 'login', loggedIn: ready === 'signed_in' } };
    }

    let mainScreen = true;
    if (ready === 'signed_in') {
      closeAfter = false;
      base.username = null;
      base.alreadySignedIn = true;
      log(`${name}: app đã đăng nhập sẵn`);
    } else {
      log(`${name}: đăng nhập với username=${username}`);
      await app.submitLogin(username, password);
      closeAfter = false;
      const o = await app.waitForOutcome({ timeoutMs: OUTCOME_TIMEOUT_MS });
      if (o.kind === 'error') {
        closeAfter = opened;
        const message = hide(o.message);
        return {
          status: 'fail',
          data: { ...base, loggedIn: false, message, durationMs: Date.now() - startedAt },
          error: `Đăng nhập thất bại: ${message}`,
        };
      }
      if (o.kind !== 'success') {
        return {
          status: 'fail',
          data: { ...base, loggedIn: false, durationMs: Date.now() - startedAt },
          error: `Không thấy kết quả đăng nhập sau ${OUTCOME_TIMEOUT_MS / 1000} giây. ${name} vẫn được để mở.`,
        };
      }
      mainScreen = await app.waitForMainScreen({ timeoutMs: MAIN_SCREEN_TIMEOUT_MS });
      log(`${name}: đăng nhập thành công${mainScreen ? ', đã thấy giao diện chính' : ''}`);
    }

    const extra = work ? await work(app, { mainScreen, driver }) : {};
    const { status = 'ok', error, ...data } = extra;
    return { status, data: { ...base, loggedIn: true, mainScreen, ...data, durationMs: Date.now() - startedAt }, ...(error ? { error } : {}) };
  } catch (e) {
    return { status: 'fail', data: { ...base, loggedIn: false }, error: `Lỗi khi điều khiển ${name}: ${hide(e?.message ?? e)}` };
  } finally {
    if (app) {
      await (closeAfter ? app.close() : app.detach()).catch((e) => log(`${name}: lỗi khi rời app: ${hide(e?.message)}`));
    }
  }
}
