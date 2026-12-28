import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { openWin32Bridge } from './win32-bridge.js';

const PROCESS_NAMES = ['AppLauncher', 'RunningWin2', 'TWP', 'Notifier'];
const ERROR_RE = /invalid|incorrect|wrong|fail|error|denied|locked|expired|not found|not exist|suspend/i;
const TITLE_RE = /^RunningWin2\s+v(\S+)\s+User:\s*(.+?)\s*\/\s*Expired Date:\s*(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)/i;
const QUIT_RE = /quit this program/i;
const DIALOG_CLASS = '#32770';

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const label = (s) => String(s ?? '').replace(/&/g, '').trim().toLowerCase();
const isEdit = (c) => /\bEDIT\b/i.test(c.cls);
const isButton = (c) => /\bBUTTON\b/i.test(c.cls);

export function parseMainTitle(title) {
  const m = String(title ?? '').match(TITLE_RE);
  return m ? { appVersion: m[1], accountId: m[2], expiredAt: m[3].replace(/\s+/, ' ') } : null;
}

export function pickLoginForm(children) {
  const edits = children.filter(isEdit).sort((a, b) => a.y - b.y);
  const button = children.find((c) => isButton(c) && label(c.text) === 'login');
  if (edits.length !== 2 || !button || !edits[1].masked) return null;
  return { username: edits[0], password: edits[1], button };
}

export function createRunningwin2Driver({ exePath, openBridge = openWin32Bridge, start, kill, sleep = realSleep, now = Date.now, pollMs = 400 }) {
  const root = path.win32.dirname(exePath).toLowerCase() + '\\';
  start ??= () =>
    new Promise((resolve, reject) => {
      const child = spawn(exePath, [], { cwd: path.dirname(exePath), detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    });
  kill ??= (pid) => new Promise((resolve) => execFile('taskkill', ['/PID', String(pid), '/F'], { windowsHide: true }, () => resolve()));

  let bridge = null;
  let form = null;
  let baseline = new Set();
  const connect = async () => (bridge ??= await openBridge());
  const processes = async () =>
    (await (await connect()).processes(PROCESS_NAMES)).filter((p) => (p.path ? p.path.toLowerCase().startsWith(root) : p.name === 'RunningWin2'));
  const windows = async () => {
    const ps = await processes();
    if (!ps.length) return [];
    const names = new Map(ps.map((p) => [p.pid, p.name]));
    return (await bridge.windows([...names.keys()])).map((w) => ({ ...w, process: names.get(w.pid) }));
  };
  const texts = (children) => children.filter((c) => !c.masked && !isEdit(c) && !isButton(c)).map((c) => c.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const dialogText = async (w) => [w.text, ...texts(await bridge.children(w.hwnd))].filter(Boolean).join(': ').slice(0, 300);

  return {
    async isRunning() {
      return (await processes()).length > 0;
    },

    launch: () => start(),

    async findLoginForm({ timeoutMs }) {
      const end = now() + timeoutMs;
      for (;;) {
        for (const w of await windows()) {
          if (w.process !== 'AppLauncher') continue;
          if (w.cls === DIALOG_CLASS) return { found: false, message: await dialogText(w) };
          const children = await bridge.children(w.hwnd);
          form = pickLoginForm(children);
          if (form) {
            baseline = new Set(texts(children));
            return { found: true };
          }
        }
        if (now() > end) return { found: false, message: null };
        await sleep(pollMs);
      }
    },

    async submitLogin(username, password) {
      if (!form) throw new Error('Chưa tìm thấy form đăng nhập');
      if (!(await bridge.setText(form.username.hwnd, username))) throw new Error('Không điền được ô ID');
      if (!(await bridge.setText(form.password.hwnd, password))) throw new Error('Không điền được ô Password');
      if (!(await bridge.click(form.button.hwnd))) throw new Error('Không bấm được nút Login');
    },

    async waitForAccount({ timeoutMs }) {
      const end = now() + timeoutMs;
      let goneSince = null;
      for (;;) {
        const all = await windows();
        for (const w of all) {
          const account = w.process === 'RunningWin2' ? parseMainTitle(w.text) : null;
          if (account) return { kind: 'success', account };
        }
        for (const w of all) {
          if (w.cls === DIALOG_CLASS) {
            const message = await dialogText(w);
            return { kind: ERROR_RE.test(message) ? 'error' : 'dialog', message };
          }
          if (w.process === 'AppLauncher') {
            const err = texts(await bridge.children(w.hwnd)).find((s) => !baseline.has(s) && ERROR_RE.test(s));
            if (err) return { kind: 'error', message: err.slice(0, 300) };
          }
        }
        if ((await processes()).length) goneSince = null;
        else if (goneSince === null) goneSince = now();
        else if (now() - goneSince > 5000) return { kind: 'closed' };
        if (now() > end) return { kind: 'timeout' };
        await sleep(pollMs);
      }
    },

    async close({ timeoutMs = 20_000 } = {}) {
      if (!bridge) return { clean: true };
      try {
        const end = now() + timeoutMs;
        const asked = new Map();
        for (;;) {
          if (!(await processes()).length) return { clean: true };
          if (now() > end) break;
          const all = (await windows()).filter((w) => w.w > 0 && w.h > 0);
          const dialog = all.find((w) => w.cls === DIALOG_CLASS);
          const isMain = (w) => w.process === 'RunningWin2' && /^RunningWin2\b/i.test(w.text) && w.cls !== DIALOG_CLASS;
          if (dialog) {
            const children = await bridge.children(dialog.hwnd);
            const yes = QUIT_RE.test(texts(children).join(' ')) && children.find((c) => isButton(c) && label(c.text) === 'yes');
            if (yes) await bridge.click(yes.hwnd);
            else await bridge.close(dialog.hwnd);
          } else {
            const target = all.find((w) => w.text && !isMain(w)) ?? all.find(isMain);
            if (target && now() - (asked.get(target.hwnd) ?? -Infinity) > 3000) {
              asked.set(target.hwnd, now());
              await bridge.close(target.hwnd);
            }
          }
          await sleep(pollMs);
        }
        for (const p of await processes()) await kill(p.pid);
        return { clean: false };
      } finally {
        this.dispose();
      }
    },

    dispose() {
      bridge?.dispose();
      bridge = null;
    },
  };
}
