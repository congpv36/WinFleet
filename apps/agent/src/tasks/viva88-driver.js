/**
 * Driver thật cho Viva88: mở trình duyệt có sẵn trên máy (channel do browser-locate.js chọn: Edge rồi Chrome; ép bằng OPSHUB_BROWSER_CHANNEL,
 * ví dụ "chrome") bằng playwright-core, ngữ cảnh mới cho mỗi job (không giữ cookie, không lưu mật khẩu).
 *
 * Trang dùng: https://www.viva88.net/b/en (tiếng Anh, theo yêu cầu người dùng). Chữ trên nút/nhãn được nhận
 * cả tiếng Anh lẫn tiếng Việt (bảng LABEL) vì cấu trúc trang hai ngôn ngữ giống nhau.
 *
 * Bản /b/en (chạy thật 2026-12-21): nút "Login", popup "OK"; trang thành viên: "Bet Credit" (= Hạn mức còn lại),
 * "Cash Balance" (= Số dư), nút "Logout".
 * Khảo sát bản tiếng Việt /b/vn, cùng cấu trúc:
 *  - Popup "Cảnh giác" (nút OK) và thông báo cookie ("Tôi đồng ý").
 *  - Nút "Đăng nhập" ở thanh trên mở hộp đăng nhập: #username, #password, nút a.btn--secondary "Đăng nhập" rộng ~350px.
 *  - Đăng nhập xong chuyển sang d.viva88.net (Home/Index rồi Sports/). Khối .c-side-account__row:
 *    "Hạn mức còn lại | UT | 1,000", "Số dư | UT | 0". Nút đăng xuất: .c-btn "Đăng Xuất".
 *  - Đăng xuất xong quay về www.viva88.net/b/vn?fromMode=3, ô #username hiện lại.
 */
const HOME_URL = 'https://www.viva88.net/b/en';

/** Nhãn trên trang, nhận cả tiếng Anh và tiếng Việt. */
const LABEL = {
  popup: /^(OK|Tôi đồng ý|I agree|Agree|Accept|Accept all)$/i,
  login: /^\s*(Đăng nhập|Login|Log in|Sign in)\s*$/i,
  logout: /^\s*(Đăng Xuất|Logout|Log out|Sign out)\s*$/i,
  credit: /hạn mức|credit|limit/i,
  balance: /số dư|balance/i,
};
const POLL_MS = 300;
const CAPTCHA_RE = /captcha|mã xác (minh|nhận)|verification code|xác minh/i;
const ERROR_RE = /sai|không đúng|không hợp lệ|invalid|incorrect|wrong|error|lỗi|thất bại|bị khóa|locked|tạm ngưng|suspend/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createViva88Driver({ channel = 'msedge', headless = process.env.OPSHUB_BROWSER_HEADLESS === '1' } = {}) {
  return {
    async open({ timeoutMs }) {
      const { chromium } = await import('playwright-core');
      const browser = await chromium.launch({ channel, headless, timeout: timeoutMs });
      try {
        const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
        const page = await context.newPage();
        await page.goto(HOME_URL, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        return makeSite(browser, context, page);
      } catch (e) {
        await browser.close().catch(() => {});
        throw e;
      }
    },
  };
}

function makeSite(browser, context, page) {
  const pages = () => context.pages();
  let baselineText = new Set();

  async function dismissPopups() {
    const all = page.getByText(LABEL.popup);
    const n = await all.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const b = all.nth(i);
      if (await b.isVisible().catch(() => false)) await b.click({ timeout: 3000 }).catch(() => {});
    }
  }

  /** Nút gửi đăng nhập: phần tử bấm được có chữ Login/"Đăng nhập" RỘNG NHẤT (nút trong hộp, không phải nút trên thanh). */
  async function submitButton() {
    const all = page.locator('button, a, [role=button], input[type=submit]').filter({ hasText: LABEL.login });
    let best = null;
    let bestW = 0;
    const n = await all.count();
    for (let i = 0; i < n; i++) {
      const box = await all.nth(i).boundingBox().catch(() => null);
      if (box && box.width > bestW) {
        best = all.nth(i);
        bestW = box.width;
      }
    }
    return best;
  }

  // Chữ trong HỘP ĐĂNG NHẬP và các vùng thông báo (alert/toast/error), không đọc cả trang: danh sách trận đấu
  // tải động có thể chứa tên như "Saigon" làm khớp nhầm mẫu lỗi. innerText không gồm giá trị ô nhập.
  const visibleLines = (p) =>
    p
      .evaluate(() => {
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const boxes = [];
        const pw = document.querySelector('#password');
        let box = pw?.closest('[class*=modal], [class*=popup], [class*=dialog], form') ?? null;
        if (!box && pw) {
          box = pw;
          for (let i = 0; box.parentElement && box.parentElement !== document.body && i < 4; i++) box = box.parentElement;
        }
        if (box && box !== document.body) boxes.push(box);
        boxes.push(...document.querySelectorAll('[role=alert], [class*=error], [class*=alert], [class*=toast], [class*=notify], [class*=message]'));
        const lines = [];
        for (const b of boxes) {
          if (!vis(b)) continue;
          for (const l of (b.innerText ?? '').split('\n')) {
            const t = l.trim();
            if (t && t.length <= 200) lines.push(t);
          }
        }
        return [...new Set(lines)];
      })
      .catch(() => []);

  const onMemberSite = () => pages().some((p) => /^https:\/\/d\.viva88\.net\//i.test(p.url()));

  /** Phần tử có thật sự nằm trên cùng tại tâm của nó không (không bị lớp phủ/hộp khác che)? */
  const onTop = (loc) =>
    loc
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && (hit === el || el.contains(hit));
      })
      .catch(() => false);

  return {
    /**
     * Mở hộp đăng nhập: ô #username/#password LUÔN được coi là "hiển thị" kể cả khi hộp chưa mở (bị che),
     * nên phải bấm "Đăng nhập" ở thanh trên rồi chờ tới khi nút gửi trong hộp thật sự nằm trên cùng.
     */
    async findLoginForm({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      let lastHeaderClick = 0;
      for (;;) {
        await dismissPopups();
        const btn = await submitButton();
        if (btn && (await onTop(btn)) && (await onTop(page.locator('#password')))) return { found: true, url: page.url() };
        if (Date.now() - lastHeaderClick > 3000) {
          const header = page.locator('a.btn--secondary', { hasText: LABEL.login }).first();
          if (await onTop(header)) {
            await header.click({ timeout: 3000 }).catch(() => {});
            lastHeaderClick = Date.now();
          }
        }
        if (Date.now() > end) return { found: false, url: page.url() };
        await sleep(POLL_MS);
      }
    },

    async submitLogin(username, password) {
      baselineText = new Set(await visibleLines(page));
      await page.locator('#username').fill(username);
      await page.locator('#password').fill(password);
      const btn = await submitButton();
      if (!btn) throw new Error('Không tìm thấy nút Đăng nhập');
      await btn.click({ timeout: 5000 });
    },

    async waitForLogin({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        if (onMemberSite()) return { kind: 'success' };
        if (!page.isClosed() && /viva88\.net/i.test(page.url())) {
          const fresh = (await visibleLines(page)).filter((l) => !baselineText.has(l));
          const cap = fresh.find((l) => CAPTCHA_RE.test(l));
          if (cap) return { kind: 'captcha', message: cap.slice(0, 200) };
          const err = fresh.find((l) => ERROR_RE.test(l));
          if (err) return { kind: 'error', message: err.slice(0, 200) };
        }
        if (Date.now() > end) return { kind: 'timeout' };
        await sleep(POLL_MS);
      }
    },

    async readCredit({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        for (const p of pages()) {
          const rows = await p
            .evaluate(() =>
              [...document.querySelectorAll('.c-side-account__row')].map((r) => {
                const title = (r.querySelector('.c-side-account__col-title')?.innerText ?? '').trim();
                const parts = [...(r.querySelector('.c-side-account__col')?.querySelectorAll('.c-text') ?? [])].map((x) => x.innerText.trim());
                return { title, currency: parts.length > 1 ? parts[0] : null, value: parts.at(-1) ?? null };
              }),
            )
            .catch(() => []);
          if (rows.length) {
            const num = (v) => {
              const n = Number(String(v ?? '').replace(/,/g, ''));
              return Number.isFinite(n) ? n : null;
            };
            const credit = rows.find((r) => LABEL.credit.test(r.title));
            const bal = rows.find((r) => LABEL.balance.test(r.title));
            return {
              found: !!(credit || bal),
              currency: (credit ?? bal)?.currency ?? null,
              creditRemaining: num(credit?.value),
              balance: num(bal?.value),
              rows,
            };
          }
        }
        if (Date.now() > end) return { found: false, rows: [] };
        await sleep(POLL_MS);
      }
    },

    async logout({ timeoutMs }) {
      const target = pages().find((p) => /d\.viva88\.net/i.test(p.url())) ?? page;
      const btn = target.locator('.c-btn', { hasText: LABEL.logout }).first();
      if (!(await btn.isVisible().catch(() => false))) return { verified: false };
      target.on('dialog', (d) => d.accept().catch(() => {}));
      await btn.click({ timeout: 5000 });
      // Đọc lại để xác minh: không còn ở trang thành viên, không còn nút Đăng Xuất, ô đăng nhập hiện lại.
      const end = Date.now() + timeoutMs;
      for (;;) {
        const p = pages().find((x) => /viva88\.net/i.test(x.url())) ?? target;
        const stillMember = onMemberSite();
        const hasLogout = (await p.locator('.c-btn', { hasText: LABEL.logout }).count().catch(() => 1)) > 0;
        const loginVisible = await p.locator('#username').isVisible().catch(() => false);
        if (!stillMember && !hasLogout && loginVisible) return { verified: true };
        if (Date.now() > end) return { verified: false };
        await sleep(POLL_MS);
      }
    },

    async close() {
      await browser.close();
    },
  };
}
