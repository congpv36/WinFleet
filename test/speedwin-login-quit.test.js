import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TASK_CATALOG, splitSecretParams, validateParams } from '@opshub/shared';
import { speedwinLoginQuit, speedwinPublicLoginQuit } from '../apps/agent/src/tasks/speedwin-login-quit.js';
import { playwinPublicLoginQuit } from '../apps/agent/src/tasks/playwin-login-quit.js';
import { playwinLogin } from '../apps/agent/src/tasks/playwin-login.js';
import { builtinTasks } from '../apps/agent/src/tasks/index.js';

const TYPE = 'app.speedwin.login_quit';
const USER = 'nguoi-dung-gia';
const PASS = 'MatKhauGia!@#9';

function driver({ running = false, ready = 'login', outcome = { kind: 'success' }, mainScreen = true, exits = true, quitError } = {}) {
  const calls = [];
  let quit = false;
  const app = {
    waitForReady: async () => ready,
    submitLogin: async (u, p) => calls.push(`submit:${u}:${p === PASS}`),
    waitForOutcome: async () => outcome,
    waitForMainScreen: async () => (calls.push('main'), mainScreen),
    quitFromMenu: async () => {
      calls.push('quit');
      if (quitError) throw quitError;
      quit = true;
    },
    close: async () => calls.push('close'),
    detach: async () => calls.push('detach'),
  };
  return {
    calls,
    find: async () => ({ running, endpoint: running ? 'http://127.0.0.1:1' : null }),
    isRunning: async () => !(quit && exits),
    launch: async () => (calls.push('launch'), app),
    attach: async () => (calls.push('attach'), app),
  };
}
const run = (d) => speedwinLoginQuit.run({ username: USER, password: PASS }, { speedwinDriver: d, speedwinExe: 'C:\\gia\\SpeedWin-Internal.exe', exitTimeoutMs: 20, exitPollMs: 5 });

test('task is registered on both sides and hides the password', () => {
  assert.ok(TASK_CATALOG[TYPE]);
  assert.equal(builtinTasks[TYPE], speedwinLoginQuit);
  assert.equal(validateParams(TYPE, { username: USER }).ok, false);
  assert.equal(splitSecretParams(TYPE, { username: USER, password: PASS }).publicParams.password, '***');
});

test('closed app: open, sign in, wait for the main screen, quit, confirm it closed', async () => {
  const d = driver();
  const r = await run(d);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.mainScreen, true);
  assert.equal(r.data.appClosed, true);
  assert.deepEqual(d.calls, ['launch', `submit:${USER}:true`, 'main', 'quit', 'detach']);
  assert.ok(!JSON.stringify(r).includes(PASS));
});

test('SpeedWin and SpeedWin-Internal are separate apps: own lock, own driver, own name', async () => {
  const type = 'app.speedwin_public.login_quit';
  assert.ok(TASK_CATALOG[type]);
  assert.equal(builtinTasks[type], speedwinPublicLoginQuit);
  assert.equal(splitSecretParams(type, { username: USER, password: PASS }).publicParams.password, '***');
  assert.notEqual(speedwinPublicLoginQuit.app, speedwinLoginQuit.app);

  const internal = driver();
  const d = driver({ outcome: { kind: 'success' }, exits: false });
  const r = await speedwinPublicLoginQuit.run(
    { username: USER, password: PASS },
    { speedwinDriver: internal, speedwinPublicDriver: d, speedwinPublicExe: 'C:\\gia\\SpeedWin.exe', exitTimeoutMs: 20, exitPollMs: 5 },
  );
  assert.equal(r.error, 'Đã bấm thoát nhưng SpeedWin chưa đóng. Kiểm tra app trên máy.');
  assert.deepEqual(internal.calls, []);
  assert.deepEqual(d.calls, ['launch', `submit:${USER}:true`, 'main', 'quit', 'detach']);
});

test('app already signed in: skip sign-in, quit, do not claim the job account', async () => {
  const d = driver({ running: true, ready: 'signed_in' });
  const r = await run(d);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.alreadySignedIn, true);
  assert.equal(r.data.username, null);
  assert.equal(r.data.appClosed, true);
  assert.deepEqual(d.calls, ['attach', 'quit', 'detach']);
});

test('main screen never shows: fail, does not quit', async () => {
  const d = driver({ mainScreen: false });
  const r = await run(d);
  assert.equal(r.status, 'fail');
  assert.deepEqual(d.calls.slice(-2), ['main', 'detach']);
});

test('quit was clicked but the app stays open: needs_human, never killed', async () => {
  const d = driver({ exits: false });
  const r = await run(d);
  assert.equal(r.status, 'needs_human');
  assert.equal(r.data.appClosed, false);
  assert.equal(d.calls.at(-1), 'detach');
});

test('wrong password or a broken quit button: fail', async () => {
  const wrong = driver({ outcome: { kind: 'error', message: 'Invalid credentials.' } });
  assert.match((await run(wrong)).error, /Invalid credentials/);
  assert.equal(wrong.calls.at(-1), 'close');
  assert.equal((await run(driver({ quitError: new Error('no button') }))).status, 'fail');
});

test('PlayWin: own task and driver, lock shared with the other PlayWin tasks', async () => {
  for (const [task, id, name] of [
    [playwinPublicLoginQuit, 'playwinPublic', 'PlayWin'],
  ]) {
    assert.ok(TASK_CATALOG[task.type], task.type);
    assert.equal(builtinTasks[task.type], task);
    assert.equal(splitSecretParams(task.type, { username: USER, password: PASS }).publicParams.password, '***');
    assert.equal(task.app, playwinLogin.app);

    const d = driver();
    const ok = await task.run({ username: USER, password: PASS }, { [`${id}Driver`]: d, [`${id}Exe`]: `C:\\gia\\${name}.exe`, exitTimeoutMs: 20, exitPollMs: 5 });
    assert.equal(ok.status, 'ok');
    assert.equal(ok.data.appClosed, true);

    const old = driver({ running: true });
    old.find = async () => ({ running: true, endpoint: null });
    const r = await task.run({ username: USER, password: PASS }, { [`${id}Driver`]: old, [`${id}Exe`]: `C:\\gia\\${name}.exe` });
    assert.equal(r.status, 'needs_human');
    assert.ok(r.error.startsWith(`${name} đang mở nhưng không có cổng điều khiển`));
    assert.deepEqual(old.calls, []);
  }
});
