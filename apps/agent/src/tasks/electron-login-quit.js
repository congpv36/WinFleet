import { SESSION_TIMEOUT_MS, withElectronApp } from './electron-session.js';

const CLICK_TIMEOUT_MS = 15_000;
const EXIT_TIMEOUT_MS = 30_000;
const POLL_MS = 1000;

async function waitForExit(driver, timeoutMs, pollMs) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    if (!(await driver.isRunning())) return true;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

export const createLoginQuitTask = (type, spec) => ({
  type,
  app: spec.lock ?? spec.id,
  needsDesktop: true,
  timeoutMs: SESSION_TIMEOUT_MS + 2 * CLICK_TIMEOUT_MS + EXIT_TIMEOUT_MS + 15_000,
  run: (params, ctx = {}) =>
    withElectronApp(spec, params, ctx, {
      async work(app, { mainScreen, driver }) {
        if (!mainScreen) {
          return { status: 'fail', appClosed: false, error: `Đã đăng nhập nhưng ${spec.name} chưa vào màn hình chính (có thể app đang tự cập nhật). App vẫn được để mở.` };
        }
        ctx.log?.(`${spec.name}: đã vào màn hình chính, bấm thoát app`);
        await app.quitFromMenu({ timeoutMs: CLICK_TIMEOUT_MS });
        const appClosed = await waitForExit(driver, ctx.exitTimeoutMs ?? EXIT_TIMEOUT_MS, ctx.exitPollMs ?? POLL_MS);
        if (!appClosed) return { status: 'needs_human', appClosed, error: `Đã bấm thoát nhưng ${spec.name} chưa đóng. Kiểm tra app trên máy.` };
        ctx.log?.(`${spec.name}: app đã đóng`);
        return { appClosed };
      },
    }),
});
