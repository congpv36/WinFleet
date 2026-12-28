import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runningwin2Account, daysLeft } from '../apps/agent/src/tasks/runningwin2-account.js';
import { createRunningwin2Driver, parseMainTitle, pickLoginForm } from '../apps/agent/src/tasks/runningwin2-driver.js';
import { locateRunningwin2, parseInstallLocations } from '../apps/agent/src/tasks/runningwin2-locate.js';
import { builtinTasks } from '../apps/agent/src/tasks/index.js';
import { TASK_CATALOG, splitSecretParams, validateParams } from '@opshub/shared';

const TYPE = 'app.runningwin2.account';
const USER = 'TKGIA001';
const PASS = 'MatKhauGia!@#9';
const EXE = 'C:\\RW-gia\\AppLauncher.exe';
const TITLE = `RunningWin2 v1.2.3.4          User: ${USER}/ Expired Date: 2030-01-23 08:55`;

function fakeWorld({ running = false, afterLogin = 'main', quitDialog = true, stuck = false } = {}) {
  const log = [];
  const killed = [];
  let clock = 0;
  let stage = running ? 'main' : 'none';
  const typed = {};
  const win = (hwnd, pid, cls, text, extra = {}) => ({ hwnd, pid, cls, text, masked: false, visible: true, x: 0, y: 0, w: 100, h: 100, ...extra });
  const processes = () => {
    if (stage === 'none') return [];
    if (stage === 'login' || stage === 'error') return [{ pid: 1, name: 'AppLauncher', path: EXE }];
    return [{ pid: 2, name: 'RunningWin2', path: 'C:\\RW-gia\\App\\ProgramRunningWin2\\RunningWin2.exe' }];
  };
  const windows = () => {
    if (stage === 'login') return [win(10, 1, 'WindowsForms10.Window.8', '4lowin Launcher')];
    if (stage === 'error') return [win(10, 1, 'WindowsForms10.Window.8', '4lowin Launcher'), win(40, 1, '#32770', 'Login')];
    if (stage === 'main') return [win(21, 2, 'WindowsForms10.Window.8', 'Latest News'), win(20, 2, 'WindowsForms10.Window.8', typed.title ?? TITLE)];
    if (stage === 'mainOnly') return [win(20, 2, 'WindowsForms10.Window.8', TITLE)];
    if (stage === 'quit') return [win(30, 2, '#32770', 'RunningWin2'), win(20, 2, 'WindowsForms10.Window.8', TITLE)];
    return [];
  };
  const children = {
    10: [
      win(13, 1, 'WindowsForms10.EDIT.app', '', { y: 30, masked: true }),
      win(12, 1, 'WindowsForms10.EDIT.app', 'cu', { y: 10 }),
      win(14, 1, 'WindowsForms10.BUTTON.app', 'Login'),
      win(15, 1, 'WindowsForms10.BUTTON.app', 'Cancel'),
    ],
    30: [win(31, 2, 'Button', '&Yes'), win(32, 2, 'Button', '&No'), win(33, 2, 'Static', 'Quit this program?')],
    40: [win(41, 1, 'Button', 'OK'), win(42, 1, 'Static', afterLogin.message ?? '')],
  };
  const bridge = {
    processes: async () => [...processes(), { pid: 99, name: 'AppLauncher', path: 'D:\\Khac\\AppLauncher.exe' }],
    windows: async (pids) => {
      assert.ok(!pids.includes(99), 'không đụng AppLauncher của phần mềm khác');
      return windows();
    },
    children: async (h) => children[h] ?? [],
    async setText(h, v) {
      typed[h] = v;
      log.push(`text:${h}`);
      return true;
    },
    async click(h) {
      log.push(`click:${h}`);
      if (h === 14) {
        if (afterLogin === 'main') stage = 'main';
        else if (afterLogin === 'other') {
          typed.title = TITLE.replace(USER, 'KHAC');
          stage = 'main';
        } else if (afterLogin === 'closed') stage = 'none';
        else if (afterLogin.message) stage = 'error';
      }
      if (h === 31) stage = 'none';
      return true;
    },
    async close(h) {
      log.push(`close:${h}`);
      if (stuck) return true;
      if (h === 21) stage = 'mainOnly';
      else if (h === 20) stage = quitDialog ? 'quit' : 'none';
      else if (h === 40) stage = 'login';
      else if (h === 10) stage = 'none';
      return true;
    },
    dispose: () => log.push('dispose'),
  };
  const driver = createRunningwin2Driver({
    exePath: EXE,
    openBridge: async () => bridge,
    start: async () => {
      log.push('start');
      stage = 'login';
    },
    kill: async (pid) => {
      killed.push(pid);
      stage = 'none';
    },
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
  });
  return { log, killed, typed, driver, stage: () => stage };
}
const run = (w, extra = {}) =>
  runningwin2Account.run({ username: USER, password: PASS, ...extra }, { runningwin2Driver: w.driver, locateRunningwin2: async () => ({ path: EXE, source: 'registry' }) });
const noPassword = (r) => assert.ok(!JSON.stringify(r).includes(PASS), 'lộ mật khẩu');

test('danh mục: có ở cả Master và Agent, mật khẩu là tham số bí mật', () => {
  assert.ok(TASK_CATALOG[TYPE]);
  assert.equal(builtinTasks[TYPE], runningwin2Account);
  assert.equal(validateParams(TYPE, { username: USER }).ok, false);
  assert.deepEqual(validateParams(TYPE, { username: USER, password: PASS, exePath: 'x' }).params, { username: USER, password: PASS });
  assert.deepEqual(splitSecretParams(TYPE, { username: USER, password: PASS }).secrets, { password: PASS });
});

test('đọc tiêu đề cửa sổ chính và số ngày còn lại', () => {
  assert.deepEqual(parseMainTitle(TITLE), { appVersion: '1.2.3.4', accountId: USER, expiredAt: '2030-01-23 08:55' });
  assert.equal(parseMainTitle('RunningWin2'), null);
  assert.equal(parseMainTitle(''), null);
  assert.equal(daysLeft('2030-01-23 08:55', new Date(2030, 0, 20, 8, 0).getTime()), 3);
  assert.equal(daysLeft('2030-01-23', new Date(2030, 0, 24, 1, 0).getTime()), -2);
});

test('form đăng nhập: chỉ nhận khi ô dưới là ô mật khẩu', () => {
  const b = { cls: 'BUTTON', text: 'Login' };
  const e = (y, masked) => ({ cls: 'EDIT', text: '', y, masked });
  assert.ok(pickLoginForm([e(30, true), e(10, false), b]));
  assert.equal(pickLoginForm([e(30, false), e(10, false), b]), null);
  assert.equal(pickLoginForm([e(10, false), b]), null);
});

test('thành công: đọc tài khoản, đóng quảng cáo rồi app, bấm Yes, không kill', async () => {
  const w = fakeWorld();
  const r = await run(w);
  assert.equal(r.status, 'ok', r.error);
  assert.equal(r.data.accountId, USER);
  assert.equal(r.data.expiredAt, '2030-01-23 08:55');
  assert.equal(r.data.closedClean, true);
  assert.equal(w.typed[12], USER);
  assert.equal(w.typed[13], PASS);
  assert.deepEqual(w.log, ['start', 'text:12', 'text:13', 'click:14', 'close:21', 'close:20', 'click:31', 'dispose']);
  assert.deepEqual(w.killed, []);
  noPassword(r);
});

test('chạy thử: thấy form, không điền, không bấm Login, đóng app', async () => {
  const w = fakeWorld();
  const r = await run(w, { dryRun: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.data.loginFormFound, true);
  assert.deepEqual(w.log, ['start', 'close:10', 'dispose']);
});

test('app đang mở sẵn: needs_human, không mở, không đóng app của người dùng', async () => {
  const w = fakeWorld({ running: true });
  const r = await run(w);
  assert.equal(r.status, 'needs_human');
  assert.deepEqual(w.log, ['dispose']);
  assert.equal(w.stage(), 'main');
});

test('hộp thoại: câu lỗi thì fail, câu lạ thì needs_human, mật khẩu bị che', async () => {
  const bad = await run(fakeWorld({ afterLogin: { message: `Invalid password ${PASS}` } }));
  assert.equal(bad.status, 'fail');
  assert.match(bad.error, /Invalid password \*\*\*/);
  noPassword(bad);
  const odd = await run(fakeWorld({ afterLogin: { message: 'Please read the notice' } }));
  assert.equal(odd.status, 'needs_human');
  assert.match(odd.error, /Please read the notice/);
});

test('đăng nhập ra tài khoản khác: needs_human', async () => {
  const r = await run(fakeWorld({ afterLogin: 'other' }));
  assert.equal(r.status, 'needs_human');
  assert.equal(r.data.loggedIn, false);
});

test('app tự đóng hoặc không trả lời: fail', async () => {
  const closed = await run(fakeWorld({ afterLogin: 'closed' }));
  assert.equal(closed.status, 'fail');
  assert.match(closed.error, /tự đóng/);
  const hang = await run(fakeWorld({ afterLogin: 'hang' }));
  assert.equal(hang.status, 'fail');
  assert.match(hang.error, /180 giây/);
});

test('không đóng được bình thường thì mới tắt tiến trình của RunningWin2', async () => {
  const w = fakeWorld({ stuck: true });
  const r = await run(w);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.closedClean, false);
  assert.deepEqual(w.killed, [2]);
});

test('tìm app: cấu hình, Registry, thư mục; không thấy thì needs_human', async () => {
  assert.deepEqual(parseInstallLocations('HKEY\\X\r\n    InstallLocation    REG_SZ    C:\\Running Win2\\\r\n    InstallLocation    REG_SZ    \r\n'), ['C:\\Running Win2\\']);
  const probe = (ok, reg = []) => ({ isRunningWin2: (p) => ok.includes(p), registry: async () => reg, driveExists: (d) => d === 'D:\\' });
  const find = (p, env = {}) => locateRunningwin2({ env, platform: 'win32', probe: p });
  assert.deepEqual(await find(probe(['C:\\A\\AppLauncher.exe'], ['C:\\Khac', 'C:\\A\\'])), { path: 'C:\\A\\AppLauncher.exe', source: 'registry' });
  assert.equal((await find(probe(['D:\\RunningWin2\\AppLauncher.exe']))).source, 'folder');
  const wrong = await find(probe(['D:\\RunningWin2\\AppLauncher.exe']), { OPSHUB_RUNNINGWIN2_EXE: 'C:\\evil.exe' });
  assert.equal(wrong.path, null);
  const none = await find(probe([]));
  const r = await runningwin2Account.run({ username: USER, password: PASS }, { locateRunningwin2: async () => none });
  assert.equal(r.status, 'needs_human');
  assert.match(r.error, /Không tìm thấy RunningWin2/);
});
