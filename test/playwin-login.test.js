// Test tác vụ app.playwin.login bằng PlayWin GIẢ (driver giả), chạy được trên mọi hệ điều hành.
// Chỉ dùng tài khoản/mật khẩu giả.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { playwinLogin } from '../apps/agent/src/tasks/playwin-login.js';
import { validateParams, splitSecretParams } from '@opshub/shared';

const ADMIN = 'test-admin-token';
const USER = 'nguoi-dung-gia';
const PASS = 'MatKhauGia!@#9';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** PlayWin giả: ghi lại mọi lời gọi để kiểm tra luồng xử lý. */
function fakeDriver({ running = false, formFound = true, outcome = { kind: 'success', url: 'file:///app#home' }, launchError } = {}) {
  const calls = [];
  return {
    calls,
    async isRunning() {
      calls.push('isRunning');
      return running;
    },
    async launch() {
      calls.push('launch');
      if (launchError) throw launchError;
      return {
        async findLoginForm() {
          calls.push('find');
          return { found: formFound, url: 'file:///app#login' };
        },
        async submitLogin(u, p) {
          calls.push(`submit:${u}:${p === PASS ? 'PASS' : 'khác'}`);
        },
        async waitForOutcome() {
          calls.push('wait');
          return outcome;
        },
        async waitForMainScreen() {
          calls.push('main');
          return { found: true, url: 'file:///app#home' };
        },
        async close() {
          calls.push('close');
        },
      };
    },
  };
}

// Đường dẫn PlayWin giả cố định: test không phụ thuộc máy chạy test có PlayWin hay không.
const FAKE_EXE = 'C:\\PlayWin-gia\\PlayWin.exe';
const runWith = (driver, extra = {}) => playwinLogin.run({ username: USER, password: PASS, ...extra }, { playwinDriver: driver, playwinExe: FAKE_EXE });
const noPassword = (obj) => assert.ok(!JSON.stringify(obj).includes(PASS), 'mật khẩu bị lộ trong kết quả');

// ---------- Kiểm tra tham số ----------

test('app.playwin.login: kiểm tra tham số', () => {
  assert.equal(validateParams('app.playwin.login', {}).ok, false);
  assert.equal(validateParams('app.playwin.login', { username: USER }).ok, false);
  assert.equal(validateParams('app.playwin.login', { username: '   ', password: PASS }).ok, false);
  assert.equal(validateParams('app.playwin.login', { username: 'a\nb', password: PASS }).ok, false);
  assert.equal(validateParams('app.playwin.login', { username: USER, password: 'x'.repeat(201) }).ok, false);
  assert.equal(validateParams('app.playwin.login', { username: USER, password: PASS, dryRun: 'yes' }).ok, false);

  const v = validateParams('app.playwin.login', { username: `  ${USER} `, password: PASS, exePath: 'C:\\evil.exe' });
  assert.equal(v.ok, true);
  assert.deepEqual(v.params, { username: USER, password: PASS }); // exePath bị bỏ: Master không chọn được exe
});

test('app.playwin.login: không tìm thấy PlayWin thì cần người, không mở gì; thấy thì báo đường dẫn đã dùng', async () => {
  const d = fakeDriver();
  const reported = [];
  const missing = { path: null, source: null, version: null, others: [], error: 'Không tìm thấy PlayWin trên máy này (giả)' };
  const r = await playwinLogin.run({ username: USER, password: PASS }, { playwinDriver: d, locatePlaywin: async () => missing, onAppsFound: (a) => reported.push(a) });
  assert.equal(r.status, 'needs_human');
  assert.match(r.error, /Không tìm thấy PlayWin/);
  assert.deepEqual(d.calls, [], 'không gọi isRunning/launch');
  assert.deepEqual(reported, [{ playwin: missing }], 'báo kết quả tìm cho agent');
  noPassword(r);

  const d2 = fakeDriver();
  const found = { path: 'D:\\PlayWin\\PlayWin.exe', source: 'registry', version: '1.6.2.0', others: [] };
  const r2 = await playwinLogin.run({ username: USER, password: PASS, dryRun: true }, { playwinDriver: d2, locatePlaywin: async () => found });
  assert.equal(r2.status, 'ok');
  assert.equal(r2.data.exePath, found.path);
  assert.equal(r2.data.exeSource, 'registry');
});

test('splitSecretParams: tách mật khẩu, phần công khai chỉ còn ***', () => {
  const { publicParams, secrets } = splitSecretParams('app.playwin.login', { username: USER, password: PASS });
  assert.deepEqual(publicParams, { username: USER, password: '***' });
  assert.deepEqual(secrets, { password: PASS });
  assert.deepEqual(splitSecretParams('net.mac.read', { expect: ['aa'] }).secrets, {});
});

// ---------- Luồng xử lý của handler ----------

test('đăng nhập thành công: ok, chờ giao diện chính rồi đóng app', async () => {
  const d = fakeDriver();
  const r = await runWith(d);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.loggedIn, true);
  assert.equal(r.data.username, USER);
  assert.equal(r.data.mainScreen, true);
  assert.deepEqual(d.calls, ['isRunning', 'launch', 'find', `submit:${USER}:PASS`, 'wait', 'main', 'close']);
  noPassword(r);
});

test('sai mật khẩu: fail kèm câu báo lỗi của app, đóng app', async () => {
  const d = fakeDriver({ outcome: { kind: 'error', message: 'Invalid credentials.' } });
  const r = await runWith(d);
  assert.equal(r.status, 'fail');
  assert.equal(r.data.loggedIn, false);
  assert.match(r.error, /Invalid credentials\./);
  assert.equal(d.calls.at(-1), 'close');
  noPassword(r);
});

test('không thấy kết quả: fail vì hết thời gian, đóng app', async () => {
  const d = fakeDriver({ outcome: { kind: 'timeout', url: 'file:///app#login' } });
  const r = await runWith(d);
  assert.equal(r.status, 'fail');
  assert.match(r.error, /Không thấy kết quả đăng nhập/);
  assert.equal(d.calls.at(-1), 'close');
});

test('PlayWin đang mở sẵn: needs_human, không mở app mới', async () => {
  const d = fakeDriver({ running: true });
  const r = await runWith(d);
  assert.equal(r.status, 'needs_human');
  assert.deepEqual(d.calls, ['isRunning']);
});

test('không thấy form đăng nhập: needs_human, đóng app', async () => {
  const d = fakeDriver({ formFound: false });
  const r = await runWith(d);
  assert.equal(r.status, 'needs_human');
  assert.deepEqual(d.calls, ['isRunning', 'launch', 'find', 'close']);
});

test('dry-run: chỉ tìm form, không điền, không bấm, đóng app', async () => {
  const d = fakeDriver();
  const r = await runWith(d, { dryRun: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.data.loginFormFound, true);
  assert.equal(r.data.loggedIn, false);
  assert.deepEqual(d.calls, ['isRunning', 'launch', 'find', 'close']);
});

test('lỗi khi mở app: fail, và mật khẩu trong thông báo lỗi bị che', async () => {
  const d = fakeDriver({ launchError: new Error(`lỗi lạ có chứa ${PASS}`) });
  const r = await runWith(d);
  assert.equal(r.status, 'fail');
  assert.match(r.error, /\*\*\*/);
  noPassword(r);
});

// ---------- Đầu-cuối qua Master: mật khẩu không lưu, không lộ ----------

const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-pw-${p}-`));
  tmp.push(d);
  return d;
};
const running = [];
let masterDir;
let master;
let base;

async function startMaster() {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir: masterDir, adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
}
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
async function waitFinal(id) {
  const end = Date.now() + 5000;
  for (;;) {
    const j = (await api(`/api/jobs/${id}`)).body;
    if (['ok', 'fail', 'needs_human', 'expired'].includes(j.status)) return j;
    if (Date.now() > end) throw new Error('waitFinal: quá thời gian');
    await sleep(25);
  }
}
async function newAgent(name, driver) {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { label: name } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name, dir });
  const make = () => {
    const a = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, context: { playwinDriver: driver, playwinExe: FAKE_EXE } });
    running.push(a);
    return a;
  };
  return { cfg, dir, make };
}

before(async () => {
  masterDir = mkdtemp('master');
  await startMaster();
});

after(async () => {
  for (const a of running) a.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('đầu-cuối: agent đăng nhập được, Master chỉ lưu và hiển thị ***', async () => {
  const driver = fakeDriver();
  const { cfg, dir, make } = await newAgent('SRV-PW1', driver);
  make().start();
  await sleep(200);

  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'app.playwin.login', params: { username: USER, password: PASS } } });
  assert.equal(created.status, 201);
  assert.equal(created.body.params.password, '***');

  const job = await waitFinal(created.body.id);
  assert.equal(job.status, 'ok');
  assert.equal(job.result.loggedIn, true);
  assert.ok(driver.calls.includes(`submit:${USER}:PASS`), 'agent phải nhận đúng mật khẩu thật');

  // Mật khẩu không có trong API, DB (jobs, audit) hay state.json của agent.
  noPassword((await api('/api/state')).body);
  noPassword(master.db.prepare('SELECT * FROM jobs').all());
  noPassword(master.db.prepare('SELECT * FROM audit').all());
  assert.ok(!fs.readFileSync(path.join(dir, 'state.json'), 'utf8').includes(PASS));
});

test('Master khởi động lại khi job còn chờ: job báo fail, không gửi job thiếu mật khẩu', async () => {
  const driver = fakeDriver();
  const { cfg, dir, make } = await newAgent('SRV-PW2', driver);
  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'app.playwin.login', params: { username: USER, password: PASS } } });
  assert.equal(created.body.status, 'queued'); // agent chưa chạy

  await master.stop();
  await startMaster(); // cùng thư mục dữ liệu, nhưng bộ nhớ (mật khẩu) đã mất

  // Agent lưu địa chỉ Master cũ (cổng khác) nên sửa lại trước khi chạy.
  const agentFile = path.join(dir, 'agent.json');
  const c = JSON.parse(fs.readFileSync(agentFile, 'utf8'));
  fs.writeFileSync(agentFile, JSON.stringify({ ...c, masterUrl: base }));
  make().start();

  const job = await waitFinal(created.body.id);
  assert.equal(job.status, 'fail');
  assert.match(job.error, /giao lại/);
  assert.ok(!driver.calls.includes('launch'), 'agent không được chạy job thiếu mật khẩu');
});
