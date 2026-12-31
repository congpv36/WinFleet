import { execFile } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { findRunningApp } from './electron-attach.js';

const ERROR_RE = /invalid|incorrect|wrong|fail|error|denied|locked|expired|not found|không đúng|sai |lỗi|thất bại|bị khóa/i;
const LOGIN_RE = /^(login|đăng nhập|登录)$/i;
const YES_RE = /^(yes|có|是)$/i;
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

const START_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$a = @("--remote-debugging-port=$env:OPSHUB_APP_PORT", '--remote-debugging-address=127.0.0.1')
(Start-Process -FilePath $env:OPSHUB_APP_PATH -WorkingDirectory (Split-Path $env:OPSHUB_APP_PATH) -ArgumentList $a -PassThru).Id
`;

function startDetached(exePath, port) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', START_SCRIPT],
      { windowsHide: true, timeout: 20_000, env: { ...process.env, OPSHUB_APP_PATH: exePath, OPSHUB_APP_PORT: String(port) } },
      (err, stdout) => {
        const pid = Number(String(stdout).trim());
        if (err || !Number.isInteger(pid) || pid <= 0) return reject(new Error(`Không mở được app tại ${exePath}`));
        resolve(pid);
      },
    );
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

export function createElectronDriver({ exePath, name }) {
  return {
    async find() {
      if (process.platform !== 'win32') return { running: false, endpoint: null };
      return findRunningApp(exePath);
    },

    async isRunning() {
      return (await findRunningApp(exePath, { attempts: 1 })).running;
    },

    async attach(endpoint, { timeoutMs }) {
      const { chromium } = await import('playwright-core');
      return makeApp(await chromium.connectOverCDP(endpoint, { timeout: timeoutMs }), null, name);
    },

    async launch({ timeoutMs }) {
      const port = await freePort();
      const pid = await startDetached(exePath, port);

      const endpoint = `http://127.0.0.1:${port}`;
      const end = Date.now() + timeoutMs;
      for (;;) {
        const ok = await fetch(`${endpoint}/json/version`).then((r) => r.ok, () => false);
        if (ok) break;
        if (Date.now() > end) {
          await killTree(pid);
          throw new Error(`${name} không mở cổng điều khiển sau ${timeoutMs / 1000} giây`);
        }
        await sleep(POLL_MS);
      }

      const { chromium } = await import('playwright-core');
      const browser = await chromium.connectOverCDP(endpoint, { timeout: timeoutMs });
      return makeApp(browser, pid, name);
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

function makeApp(browser, pid, name) {
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  let loginPage = null;
  let baselineLines = new Set();
  let baselinePages = new Set();

  const visibleLines = (page) =>
    page
      .evaluate(() => (document.body?.innerText ?? '').split('\n').map((s) => s.trim()).filter(Boolean))
      .catch(() => []);

  const isLoginUrl = (url) => /#\/?login/.test(url);

  async function mainPage() {
    for (const p of pages()) {
      if (p.isClosed() || isLoginUrl(p.url()) || !p.url().includes('#') || p.url().includes('#initApp')) continue;
      const ready = await p
        .evaluate(() => window.electron?.ipcRenderer?.invoke('GetDataSetting').then((s) => !!s?.id, () => false))
        .catch(() => false);
      if (ready) return p;
    }
    return null;
  }

  return {
    async waitForReady({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        for (const p of pages()) {
          if (!isLoginUrl(p.url())) continue;
          const n = await p.locator('input[type=password]').count().catch(() => 0);
          if (n > 0) {
            loginPage = p;
            return 'login';
          }
        }
        if (await mainPage()) return 'signed_in';
        if (Date.now() > end) return 'unknown';
        await sleep(POLL_MS);
      }
    },

    async submitLogin(username, password) {
      if (!loginPage) throw new Error('Chưa tìm thấy form đăng nhập');
      baselineLines = new Set(await visibleLines(loginPage));
      baselinePages = new Set(pages());
      await loginPage.locator('input[type=text]').first().fill(username);
      await loginPage.locator('input[type=password]').first().fill(password);
      await loginPage.getByRole('button', { name: LOGIN_RE }).click();
    },

    async waitForOutcome({ timeoutMs }) {
      const end = Date.now() + timeoutMs;
      for (;;) {
        if (loginPage.isClosed()) {
          return { kind: 'success', url: pages()[0]?.url() ?? null };
        }
        if (!isLoginUrl(loginPage.url())) return { kind: 'success', url: loginPage.url() };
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
        if (await mainPage()) return true;
        if (Date.now() > end) return false;
        await sleep(POLL_MS);
      }
    },

    async evaluateMain(fn) {
      const page = await mainPage();
      if (!page) throw new Error(`Không thấy giao diện chính của ${name}`);
      return page.evaluate(fn);
    },

    async quitFromMenu({ timeoutMs }) {
      const page = await mainPage();
      if (!page) throw new Error(`Không thấy giao diện chính của ${name}`);
      await page.getByRole('button', { name: '✕', exact: true }).first().click({ timeout: timeoutMs });
      await page.getByRole('alertdialog').getByRole('button', { name: YES_RE }).click({ timeout: timeoutMs }).catch((e) => {
        if (!page.isClosed()) throw e;
      });
    },

    async detach() {
      await browser.close();
    },

    async close() {
      await browser.close().catch(() => {});
      await killTree(pid);
      for (let i = 0; i < 20 && isAlive(pid); i++) await sleep(250);
      if (isAlive(pid)) await killTree(pid, { force: true });
    },
  };
}
