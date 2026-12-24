import { createViva88Driver } from './viva88-driver.js';
import { locateBrowser } from './browser-locate.js';

const OPEN_TIMEOUT_MS = 45_000;
const LOGIN_TIMEOUT_MS = 30_000;
const CREDIT_TIMEOUT_MS = 20_000;
const LOGOUT_TIMEOUT_MS = 20_000;

/**
 * web.viva88.credit - mở trang Viva88, ĐĂNG NHẬP, LẤY CREDIT (Hạn mức còn lại, Số dư), rồi ĐĂNG XUẤT.
 *
 * Kết quả:
 *   ok           lấy được credit VÀ đã xác minh đăng xuất (đọc lại: nút Đăng Xuất biến mất, ô đăng nhập hiện lại)
 *   fail         sai tài khoản/mật khẩu (kèm câu báo lỗi của trang), không mở được trang, hết thời gian
 *   needs_human  gặp captcha/mã xác minh, hoặc lấy được credit nhưng KHÔNG xác minh được đã đăng xuất
 * dryRun: mở trang, tìm thấy form đăng nhập rồi đóng trình duyệt; KHÔNG điền, KHÔNG bấm.
 *
 * Địa chỉ trang cố định trong code (không nhận từ job). Trình duyệt mở mới cho mỗi job (không giữ cookie).
 * Trình duyệt: agent tự tìm Edge rồi Chrome trên máy (browser-locate.js); không có thì needs_human, không mở gì.
 * Nhánh "sai mật khẩu" chưa thấy thật (chưa thử để tránh khóa tài khoản): nhận biết theo câu báo lỗi trên trang.
 * Mật khẩu không bao giờ được đưa vào data, error hay log.
 */
export const viva88Credit = {
  type: 'web.viva88.credit',
  // Mở cửa sổ trình duyệt: cần phiên Windows có màn hình (agent kiểm trước khi chạy).
  needsDesktop: true,
  timeoutMs: OPEN_TIMEOUT_MS + LOGIN_TIMEOUT_MS + CREDIT_TIMEOUT_MS + LOGOUT_TIMEOUT_MS + 20_000,

  async run(params, ctx = {}) {
    const log = ctx.log ?? (() => {});
    const { username, password, dryRun = false } = params;
    // Tìm trình duyệt trên máy; báo kết quả cho agent (agent gửi lại Master để hiện trên trang Agent).
    // Test cắm driver giả thì bỏ qua bước tìm, trừ khi cắm cả locateBrowser giả.
    const browser = ctx.viva88Driver && !ctx.locateBrowser ? null : await (ctx.locateBrowser ?? locateBrowser)();
    if (browser) ctx.onAppsFound?.({ browser });
    if (browser && !browser.channel) {
      return { status: 'needs_human', data: { username, dryRun, loggedIn: false }, error: browser.error };
    }
    const driver = ctx.viva88Driver ?? createViva88Driver({ channel: browser.channel });
    // Che mật khẩu; chỉ giữ dòng đầu, bỏ mã màu ANSI (lỗi Playwright kèm cả nhật ký gọi hàm dài).
    const hide = (s) =>
      String(s ?? '')
        .split(password)
        .join('***')
        .replace(/\x1b\[[0-9;]*m/g, '')
        .split('\n')[0]
        .slice(0, 300);
    const base = { username, dryRun, ...(browser ? { browser: browser.channel, browserVersion: browser.version } : {}) };
    const startedAt = Date.now();

    let site = null;
    try {
      log('Viva88: mở trang');
      site = await driver.open({ timeoutMs: OPEN_TIMEOUT_MS });

      const form = await site.findLoginForm({ timeoutMs: 15_000 });
      if (!form.found) {
        return { status: 'needs_human', data: { ...base, loggedIn: false, url: form.url ?? null }, error: 'Không thấy form đăng nhập Viva88' };
      }
      if (dryRun) {
        log('Viva88: dry-run, đã thấy form đăng nhập, không điền');
        return { status: 'ok', data: { ...base, loginFormFound: true, loggedIn: false } };
      }

      log(`Viva88: đăng nhập với username=${username}`);
      await site.submitLogin(username, password);
      const o = await site.waitForLogin({ timeoutMs: LOGIN_TIMEOUT_MS });
      if (o.kind === 'captcha') {
        return { status: 'needs_human', data: { ...base, loggedIn: false, message: hide(o.message) }, error: `Viva88 yêu cầu xác minh: ${hide(o.message)}` };
      }
      if (o.kind === 'error') {
        const message = hide(o.message);
        return { status: 'fail', data: { ...base, loggedIn: false, message }, error: `Đăng nhập thất bại: ${message}` };
      }
      if (o.kind !== 'success') {
        return { status: 'fail', data: { ...base, loggedIn: false }, error: `Không thấy kết quả đăng nhập sau ${LOGIN_TIMEOUT_MS / 1000} giây` };
      }

      const credit = await site.readCredit({ timeoutMs: CREDIT_TIMEOUT_MS });
      log(`Viva88: đã đăng nhập, ${credit.found ? 'đọc được credit' : 'KHÔNG đọc được credit'}, đăng xuất`);
      const out = await site.logout({ timeoutMs: LOGOUT_TIMEOUT_MS });
      const data = {
        ...base,
        loggedIn: true,
        currency: credit.currency ?? null,
        creditRemaining: credit.creditRemaining ?? null,
        balance: credit.balance ?? null,
        rows: credit.rows ?? [],
        loggedOut: out.verified,
        durationMs: Date.now() - startedAt,
      };
      if (!out.verified) {
        return { status: 'needs_human', data, error: 'Đã lấy credit nhưng không xác minh được đã đăng xuất; kiểm tra tài khoản' };
      }
      if (!credit.found) return { status: 'fail', data, error: 'Đăng nhập được nhưng không đọc được credit (giao diện trang có thể đã đổi)' };
      return { status: 'ok', data };
    } catch (e) {
      return { status: 'fail', data: { ...base, loggedIn: false }, error: `Lỗi khi thao tác Viva88: ${hide(e?.message ?? e)}` };
    } finally {
      if (site) await site.close().catch((e) => log(`Viva88: lỗi khi đóng trình duyệt: ${hide(e?.message)}`));
    }
  },
};
