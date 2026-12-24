import { spawn, execFile } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

const ERROR_RE = /invalid|incorrect|wrong|fail|error|denied|locked|expired|not found|không đúng|sai |lỗi|thất bại|bị khóa/i;
const POLL_MS = 250;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (file, args) =>
  new Promise((resolve) => execFile(file, args, { windowsHide: true }, (err, stdout) => resolve(err ? '' : String(stdout))));

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function createPlaywinDriver({ exePath }) {
  const imageName = path.win32.basename(exePath);

  return {
    async isRunning() {
      if (process.platform !== 'win32') return false;
      const out = await run('tasklist', ['/FI', `IMAGENAME eq ${imageName}`, '/FO', 'CSV', '/NH']);
      return out.toLowerCase().includes(`"${imageName.toLowerCase()}"`);
    },

    async launch({ timeoutMs }) {
      const port = await freePort();
      let spawnError = null;
      const child = spawn(exePath, [`--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1'], {
        cwd: path.dirname(exePath),
        detached: true,
        stdio: 'ignore',
      });
      child.on('error', (e) => (spawnError = e));
      child.unref();

      const endpoint = `http://127.0.0.1:${port}`;
      const end = Date.now() + timeoutMs;
      for (;;) {
        if (spawnError) {
          throw new Error(spawnError.code === 'ENOENT' ? `Không tìm thấy PlayWin tại ${exePath}` : spawnError.message);
        }
        const ok = await fetch(`${endpoint}/json/version`).then((r) => r.ok, () => false);
        if (ok) break;
        if (Date.now() > end) {
          await killTree(child.pid);
          throw new Error(`PlayWin không mở cổng điều khiển sau ${timeoutMs / 1000} giây`);
        }
        await sleep(POLL_MS);
      }

      const { chromium } = await import('playwright-core');
      const browser = await chromium.connectOverCDP(endpoint, { timeout: timeoutMs });
      return makeApp(browser, child.pid);
    },
  };
}

async function killTree(pid, { force = false } = {}) {
  if (!pid) return;
  if (process.platform === 'win32') {
    await run('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])]);
  } else {
    try {
      process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    } catch {
    }
  }
}

function makeApp(browser, pid) {
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  let loginPage = null;
  let baselineLines = new Set();
  let baselinePages = new Set();

  const visibleLines = (page) =>
    page
      .evaluate(() => (document.body?.innerText ?? '').split('\n').map((s) => s.trim()).filter(Boolean))
      .catch(() => []);

  return {
    async findLoginForm({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        for (const p of pages()) {
          if (!p.url().includes('#login')) continue;
          const n = await p.locator('input[type=password]').count().catch(() => 0);
          if (n > 0) {
            loginPage = p;
            return { found: true, url: p.url() };
          }
        }
        if (Date.now() > end) return { found: false, url: pages().map((p) => p.url()).join(' | ') || null };
        await sleep(POLL_MS);
      }
    },

    async submitLogin(username, password) {
      if (!loginPage) throw new Error('Chưa tìm thấy form đăng nhập');
      baselineLines = new Set(await visibleLines(loginPage));
      baselinePages = new Set(pages());
      await loginPage.locator('input[type=text]').first().fill(username);
      await loginPage.locator('input[type=password]').first().fill(password);
      await loginPage.getByRole('button', { name: 'Login', exact: true }).click();
    },

    async waitForOutcome({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        if (loginPage.isClosed()) {
          return { kind: 'success', url: pages()[0]?.url() ?? null };
        }
        if (!loginPage.url().includes('#login')) return { kind: 'success', url: loginPage.url() };
        const fresh = pages().find((p) => !baselinePages.has(p));
        if (fresh) return { kind: 'success', url: fresh.url() };

        const newLines = (await visibleLines(loginPage)).filter((l) => !baselineLines.has(l));
        const err = newLines.find((l) => ERROR_RE.test(l));
        if (err) return { kind: 'error', message: err.slice(0, 200) };

        if (Date.now() > end) return { kind: 'timeout', url: loginPage.url() };
        await sleep(POLL_MS);
      }
    },

    async waitForMainScreen({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        for (const p of pages()) {
          if (p.isClosed() || p.url().includes('#login')) continue;
          if ((await visibleLines(p)).length > 0) return { found: true, url: p.url() };
        }
        if (Date.now() > end) return { found: false, url: null };
        await sleep(POLL_MS);
      }
    },

    async close() {
      await browser.close().catch(() => {});
      await killTree(pid);
      for (let i = 0; i < 20 && isAlive(pid); i++) await sleep(250);
      if (isAlive(pid)) await killTree(pid, { force: true });
    },
  };
}
