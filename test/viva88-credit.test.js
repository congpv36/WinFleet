// Test tác vụ web.viva88.credit bằng trang Viva88 GIẢ (driver giả). Chỉ dùng tài khoản/mật khẩu giả.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { viva88Credit } from '../apps/agent/src/tasks/viva88-credit.js';
import { validateParams } from '@opshub/shared';

const ADMIN = 'test-admin-token';
const USER = 'TAIKHOANGIA01';
const PASS = 'MatKhauGia#77';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CREDIT = { found: true, currency: 'UT', creditRemaining: 1000, balance: 0, rows: [{ title: 'Hạn mức còn lại', currency: 'UT', value: '1,000' }] };

function fakeDriver({ formFound = true, login = { kind: 'success' }, credit = CREDIT, logout = { verified: true }, openError } = {}) {
  const calls = [];
  return {
    calls,
    async open() {
      calls.push('open');
      if (openError) throw openError;
      return {
        async findLoginForm() {
          calls.push('find');
          return { found: formFound, url: 'https://www.viva88.net/b/vn' };
        },
        async submitLogin(u, p) {
          calls.push(`submit:${u}:${p === PASS ? 'PASS' : 'khác'}`);
        },
        async waitForLogin() {
          calls.push('wait');
          return login;
        },
        async readCredit() {
          calls.push('credit');
          return credit;
        },
        async logout() {
          calls.push('logout');
          return logout;
        },
        async close() {
          calls.push('close');
        },
      };
    },
  };
}

const runWith = (driver, extra = {}) => viva88Credit.run({ username: USER, password: PASS, ...extra }, { viva88Driver: driver });
const noPassword = (obj) => assert.ok(!JSON.stringify(obj).includes(PASS), 'mật khẩu bị lộ');

test('web.viva88.credit: máy không có trình duyệt thì cần người, không mở gì; có thì ghi trình duyệt đã dùng', async () => {
  const d = fakeDriver();
  const reported = [];
  const none = { channel: null, path: null, version: null, others: [], error: 'Máy chưa cài Microsoft Edge hoặc Google Chrome (giả)' };
  const r = await viva88Credit.run({ username: USER, password: PASS }, { viva88Driver: d, locateBrowser: () => none, onAppsFound: (a) => reported.push(a) });
  assert.equal(r.status, 'needs_human');
  assert.match(r.error, /Máy chưa cài Microsoft Edge hoặc Google Chrome/);
  assert.deepEqual(d.calls, [], 'không mở trình duyệt');
  assert.deepEqual(reported, [{ browser: none }]);
  noPassword(r);

  const edge = { channel: 'msedge', path: 'C:\\Edge\\msedge.exe', version: '159.0.4402.78', source: 'auto', others: [] };
  const r2 = await viva88Credit.run({ username: USER, password: PASS, dryRun: true }, { viva88Driver: fakeDriver(), locateBrowser: async () => edge });
  assert.equal(r2.status, 'ok');
  assert.equal(r2.data.browser, 'msedge');
  assert.equal(r2.data.browserVersion, '159.0.4402.78');
});

test('web.viva88.credit: kiểm tra tham số, không nhận địa chỉ trang từ job', () => {
  assert.equal(validateParams('web.viva88.credit', { username: USER }).ok, false);
  const v = validateParams('web.viva88.credit', { username: USER, password: PASS, url: 'https://evil.example' });
  assert.equal(v.ok, true);
  assert.deepEqual(v.params, { username: USER, password: PASS });
});

test('thành công: lấy credit, đăng xuất đã xác minh, đóng trình duyệt', async () => {
  const d = fakeDriver();
  const r = await runWith(d);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.creditRemaining, 1000);
  assert.equal(r.data.balance, 0);
  assert.equal(r.data.currency, 'UT');
  assert.equal(r.data.loggedOut, true);
  assert.deepEqual(d.calls, ['open', 'find', `submit:${USER}:PASS`, 'wait', 'credit', 'logout', 'close']);
  noPassword(r);
});

test('không xác minh được đăng xuất: needs_human (vẫn trả credit)', async () => {
  const r = await runWith(fakeDriver({ logout: { verified: false } }));
  assert.equal(r.status, 'needs_human');
  assert.equal(r.data.creditRemaining, 1000);
  assert.match(r.error, /đăng xuất/);
});

test('đăng nhập được nhưng không đọc được credit: fail, vẫn đăng xuất', async () => {
  const d = fakeDriver({ credit: { found: false, rows: [] } });
  const r = await runWith(d);
  assert.equal(r.status, 'fail');
  assert.ok(d.calls.includes('logout'));
});

test('sai mật khẩu: fail kèm câu báo lỗi của trang, không đọc credit', async () => {
  const d = fakeDriver({ login: { kind: 'error', message: 'Tên truy cập hoặc mật khẩu không đúng' } });
  const r = await runWith(d);
  assert.equal(r.status, 'fail');
  assert.match(r.error, /không đúng/);
  assert.ok(!d.calls.includes('credit'));
  assert.equal(d.calls.at(-1), 'close');
});

test('captcha: needs_human', async () => {
  const r = await runWith(fakeDriver({ login: { kind: 'captcha', message: 'Vui lòng nhập mã xác minh' } }));
  assert.equal(r.status, 'needs_human');
});

test('hết thời gian đăng nhập: fail', async () => {
  const r = await runWith(fakeDriver({ login: { kind: 'timeout' } }));
  assert.equal(r.status, 'fail');
  assert.match(r.error, /Không thấy kết quả/);
});

test('dry-run: chỉ tìm form, không điền, không bấm', async () => {
  const d = fakeDriver();
  const r = await runWith(d, { dryRun: true });
  assert.equal(r.status, 'ok');
  assert.equal(r.data.loginFormFound, true);
  assert.deepEqual(d.calls, ['open', 'find', 'close']);
});

test('lỗi khi mở trình duyệt: fail, mật khẩu trong lỗi bị che', async () => {
  const r = await runWith(fakeDriver({ openError: new Error(`lỗi lạ ${PASS}`) }));
  assert.equal(r.status, 'fail');
  noPassword(r);
});

// ---------- Đầu-cuối qua Master ----------
const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-viva-${p}-`));
  tmp.push(d);
  return d;
};
let master;
let base;
let agent;
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir: mkdtemp('master'), adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: () => {} });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});

after(async () => {
  agent?.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('đầu-cuối: Master giao, agent lấy credit; mật khẩu chỉ hiện ***', async () => {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { label: 'SRV-VIVA' } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name: 'SRV-VIVA', dir });
  const driver = fakeDriver();
  agent = createAgent({ dir, log: () => {}, reconnectMinMs: 50, context: { viva88Driver: driver } });
  agent.start();
  await sleep(200);

  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'web.viva88.credit', params: { username: USER, password: PASS } } });
  assert.equal(created.status, 201);
  assert.equal(created.body.params.password, '***');

  let job;
  for (let i = 0; i < 200; i++) {
    job = (await api(`/api/jobs/${created.body.id}`)).body;
    if (['ok', 'fail', 'needs_human'].includes(job.status)) break;
    await sleep(25);
  }
  assert.equal(job.status, 'ok');
  assert.equal(job.result.creditRemaining, 1000);
  assert.ok(driver.calls.includes(`submit:${USER}:PASS`));
  noPassword(master.db.prepare('SELECT * FROM jobs').all());
  noPassword((await api('/api/state')).body);
  assert.ok(!fs.readFileSync(path.join(dir, 'state.json'), 'utf8').includes(PASS));
});
