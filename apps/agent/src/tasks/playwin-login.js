import { createPlaywinDriver } from './playwin-driver.js';
import { locatePlaywin } from './playwin-locate.js';

const LAUNCH_TIMEOUT_MS = 30_000;
const FORM_TIMEOUT_MS = 20_000;
const OUTCOME_TIMEOUT_MS = 20_000;
const MAIN_SCREEN_TIMEOUT_MS = 10_000;

/**
 * app.playwin.login - MỞ PlayWin và ĐĂNG NHẬP bằng username/password trong tham số job.
 *
 * Kết quả:
 *   ok           đăng nhập thành công: chờ giao diện chính hiện ra rồi ĐÓNG app
 *   fail         sai tài khoản/mật khẩu (kèm đúng câu báo lỗi của app), không mở được app, hết thời gian
 *   needs_human  PlayWin đang mở sẵn, hoặc không thấy màn hình đăng nhập
 * dryRun: mở app, tìm thấy form đăng nhập rồi đóng app, KHÔNG điền và KHÔNG bấm.
 *
 * Đường dẫn exe KHÔNG nhận từ tham số job (để Master không thể bắt agent chạy exe tùy ý):
 * agent tự tìm trên máy (playwin-locate.js: cấu hình tay, Registry, shortcut, tiến trình, thư mục thường gặp).
 * Không thấy thì trả needs_human, không mở gì.
 *
 * Cách nhận biết thành công hiện là PHỎNG ĐOÁN (chưa thấy màn hình thành công thật): rời trang #login,
 * trang đăng nhập đóng, hoặc có cửa sổ mới sau khi bấm Login. Thất bại đã kiểm chứng: dòng "Invalid credentials.".
 *
 * Mật khẩu không bao giờ được đưa vào data, error hay log.
 */
export const playwinLogin = {
  type: 'app.playwin.login',
  // Mở cửa sổ app: cần phiên Windows có màn hình (agent kiểm trước khi chạy).
  needsDesktop: true,
  timeoutMs: LAUNCH_TIMEOUT_MS + FORM_TIMEOUT_MS + OUTCOME_TIMEOUT_MS + MAIN_SCREEN_TIMEOUT_MS + 20_000,

  async run(params, ctx = {}) {
    const log = ctx.log ?? (() => {});
    const { username, password, dryRun = false } = params;
    // Tìm PlayWin trên máy; báo kết quả tìm cho agent (agent gửi lại Master để hiện trên trang Agent).
    const found = ctx.playwinExe
      ? { path: ctx.playwinExe, source: 'config', version: null, others: [] }
      : await (ctx.locatePlaywin ?? locatePlaywin)();
    ctx.onAppsFound?.({ playwin: found });
    if (!found.path) {
      return { status: 'needs_human', data: { username, dryRun, loggedIn: false }, error: found.error };
    }
    const exePath = found.path;
    const driver = ctx.playwinDriver ?? createPlaywinDriver({ exePath });
    // Che mật khẩu; chỉ giữ dòng đầu, bỏ mã màu ANSI (lỗi Playwright kèm cả nhật ký gọi hàm dài).
    const hide = (s) =>
      String(s ?? '')
        .split(password)
        .join('***')
        .replace(/\x1b\[[0-9;]*m/g, '')
        .split('\n')[0]
        .slice(0, 300);
    const base = { username, dryRun, exePath, exeSource: found.source };
    const startedAt = Date.now();

    if (await driver.isRunning()) {
      return {
        status: 'needs_human',
        data: { ...base, loggedIn: false },
        error: 'PlayWin đang mở sẵn. Đóng PlayWin trên máy rồi giao lại job.',
      };
    }

    let app = null;
    try {
      log('PlayWin: đang mở app');
      app = await driver.launch({ timeoutMs: LAUNCH_TIMEOUT_MS });

      const form = await app.findLoginForm({ timeoutMs: FORM_TIMEOUT_MS });
      if (!form.found) {
        return {
          status: 'needs_human',
          data: { ...base, loggedIn: false, url: form.url ?? null },
          error: 'Không thấy màn hình đăng nhập PlayWin (có thể đã đăng nhập sẵn hoặc app hiện hộp thoại khác).',
        };
      }
      if (dryRun) {
        log('PlayWin: dry-run, đã thấy form đăng nhập, không điền');
        return { status: 'ok', data: { ...base, loginFormFound: true, loggedIn: false } };
      }

      log(`PlayWin: đăng nhập với username=${username}`);
      await app.submitLogin(username, password);
      const o = await app.waitForOutcome({ timeoutMs: OUTCOME_TIMEOUT_MS });

      if (o.kind === 'success') {
        // Chờ giao diện chính hiện ra (để chắc app đã vào hẳn), rồi finally sẽ đóng app.
        const main = await app.waitForMainScreen({ timeoutMs: MAIN_SCREEN_TIMEOUT_MS });
        log(`PlayWin: đăng nhập thành công${main.found ? ', đã thấy giao diện chính' : ''}, đóng app`);
        return {
          status: 'ok',
          data: { ...base, loggedIn: true, mainScreen: main.found, url: main.url ?? o.url ?? null, detection: 'phỏng đoán', durationMs: Date.now() - startedAt },
        };
      }
      const durationMs = Date.now() - startedAt;
      if (o.kind === 'error') {
        const message = hide(o.message);
        return { status: 'fail', data: { ...base, loggedIn: false, message, durationMs }, error: `Đăng nhập thất bại: ${message}` };
      }
      return {
        status: 'fail',
        data: { ...base, loggedIn: false, url: o.url ?? null, durationMs },
        error: `Không thấy kết quả đăng nhập sau ${OUTCOME_TIMEOUT_MS / 1000} giây`,
      };
    } catch (e) {
      return { status: 'fail', data: { ...base, loggedIn: false }, error: `Lỗi khi điều khiển PlayWin: ${hide(e?.message ?? e)}` };
    } finally {
      // Mọi trường hợp (thành công, thất bại, dry-run): đóng app agent đã mở, nên cổng debug cũng tắt theo.
      if (app) await app.close().catch((e) => log(`PlayWin: lỗi khi đóng app: ${hide(e?.message)}`));
    }
  },
};
