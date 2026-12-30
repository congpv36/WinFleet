import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createMaster, seedSession, sha256, testDatabase } from './helpers/master.js';
import { LoginThrottle } from '../apps/master/dist/modules/auth/login-throttle.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN = 'phien-quan-tri';
const PASS = 'Mat-khau-gia-0001';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opshub-auth-'));
let master;
let base;
let n = 0;

async function call(p, { method = 'GET', body, token, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { cookie: `winfleet_session=${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null, text, setCookie, token: /winfleet_session=([^;]+)/.exec(setCookie ?? '')?.[1] };
}
const post = (p, body, token, headers) => call(p, { method: 'POST', body, token, headers });
const put = (p, body, token) => call(p, { method: 'PUT', body, token });
const login = (username, password) => post('/api/auth/login', { username, password });
const denied = (r, status, error) => assert.deepEqual([r.status, r.data.error], [status, error]);

async function newUser(role = 'operator') {
  const username = `nguoi-${++n}`;
  const r = await post('/api/users', { username, role }, ADMIN);
  assert.equal(r.status, 201);
  return { id: r.data.user.id, username, temp: r.data.password };
}
async function readyUser(role) {
  const u = await newUser(role);
  const first = await login(u.username, u.temp);
  const done = await post('/api/auth/password', { current: u.temp, next: PASS }, first.token);
  assert.equal(done.status, 200);
  return { ...u, token: done.token };
}

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, sweepMs: 100, log: () => {} });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});
after(async () => {
  await master.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('chưa đăng nhập: 401; token kiểu cũ không còn tác dụng', async () => {
  denied(await call('/api/state'), 401, 'unauthorized');
  denied(await call('/api/state', { headers: { authorization: `Bearer ${ADMIN}` } }), 401, 'unauthorized');
  denied(await call('/api/state', { token: 'bia-ra' }), 401, 'unauthorized');
  assert.deepEqual((await call('/api/auth/session')).data, { user: null, needsSetup: false, devLogin: false });
});

test('lần đầu bắt đổi mật khẩu tạm, đổi xong mới dùng được; mật khẩu tạm hết tác dụng', async () => {
  const u = await newUser('operator');
  const first = await login(`  ${u.username.toUpperCase()} `, u.temp);
  assert.equal(first.status, 200);
  assert.equal(first.data.user.mustChangePassword, true);
  assert.match(first.setCookie, /HttpOnly/i);
  assert.match(first.setCookie, /SameSite=Strict/i);
  denied(await call('/api/state', { token: first.token }), 403, 'password_change_required');

  denied(await post('/api/auth/password', { current: 'sai', next: PASS }, first.token), 400, 'wrong_password');
  denied(await post('/api/auth/password', { current: u.temp, next: 'ngan' }, first.token), 400, 'weak_password');
  denied(await post('/api/auth/password', { current: u.temp, next: `${u.username}-123456` }, first.token), 400, 'weak_password');
  denied(await post('/api/auth/password', { current: u.temp, next: u.temp }, first.token), 400, 'same_password');

  const done = await post('/api/auth/password', { current: u.temp, next: PASS }, first.token);
  assert.equal(done.status, 200);
  assert.equal(done.data.user.mustChangePassword, false);
  assert.notEqual(done.token, first.token);
  assert.equal((await call('/api/state', { token: done.token })).status, 200);
  denied(await call('/api/state', { token: first.token }), 401, 'unauthorized');
  denied(await login(u.username, u.temp), 401, 'invalid_login');
});

test('sai mật khẩu và tên không tồn tại trả lời giống hệt nhau', async () => {
  const u = await newUser();
  const a = await login(u.username, 'sai-mat-khau');
  const b = await login('khong-co-ai', 'sai-mat-khau');
  denied(a, 401, 'invalid_login');
  assert.equal(a.text, b.text);
  for (const body of [{}, { username: 5, password: {} }, { username: 'a\u0000b', password: 'x' }]) {
    denied(await post('/api/auth/login', body), 401, 'invalid_login');
  }
});

test('đăng xuất: phiên cũ không dùng lại được', async () => {
  const u = await readyUser('viewer');
  assert.equal((await post('/api/auth/logout', {}, u.token)).status, 200);
  denied(await call('/api/state', { token: u.token }), 401, 'unauthorized');
});

test('phiên hết hạn khi không dùng 12 giờ hoặc quá thời hạn tối đa; hỏi trạng thái không gia hạn', async () => {
  const u = await readyUser('viewer');
  const hash = sha256(u.token);
  const age = (h) => master.query(`UPDATE sessions SET last_seen_at = now() - interval '${h} hours' WHERE token_hash = $1`, [hash]);
  const idle = async () => Number((await master.query('SELECT extract(epoch FROM now() - last_seen_at) AS s FROM sessions WHERE token_hash = $1', [hash]))[0].s);
  await age(11);
  assert.equal((await call('/api/state', { token: u.token })).status, 200);
  assert.ok((await idle()) > 3600 * 10);
  assert.equal((await call('/api/workflows', { token: u.token })).status, 200);
  assert.ok((await idle()) < 60);
  await age(13);
  denied(await call('/api/state', { token: u.token }), 401, 'unauthorized');

  const again = await login(u.username, PASS);
  await master.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [sha256(again.token)]);
  denied(await call('/api/state', { token: again.token }), 401, 'unauthorized');
});

test('đổi vai trò và khóa tài khoản có hiệu lực ngay', async () => {
  const u = await readyUser('operator');
  assert.equal((await post('/api/workflows', {}, u.token)).status, 400);
  assert.equal((await put(`/api/users/${u.id}`, { role: 'viewer' }, ADMIN)).status, 200);
  denied(await post('/api/workflows', {}, u.token), 403, 'forbidden');
  assert.equal((await put(`/api/users/${u.id}`, { disabled: true }, ADMIN)).data.disabled, true);
  denied(await call('/api/state', { token: u.token }), 401, 'unauthorized');
  denied(await login(u.username, PASS), 403, 'account_disabled');
  denied(await login(u.username, 'sai'), 401, 'invalid_login');
  await put(`/api/users/${u.id}`, { disabled: false }, ADMIN);
  denied(await call('/api/state', { token: u.token }), 401, 'unauthorized');
  assert.equal((await login(u.username, PASS)).status, 200);
});

test('đặt lại mật khẩu: đăng xuất mọi nơi, mật khẩu cũ hết tác dụng', async () => {
  const u = await readyUser('operator');
  const r = await post(`/api/users/${u.id}/reset-password`, {}, ADMIN);
  assert.equal(r.status, 200);
  denied(await call('/api/state', { token: u.token }), 401, 'unauthorized');
  denied(await login(u.username, PASS), 401, 'invalid_login');
  assert.equal((await login(u.username, r.data.password)).data.user.mustChangePassword, true);
});

test('dữ liệu người dùng không hợp lệ bị từ chối', async () => {
  const u = await newUser();
  for (const username of ['', 'ab', 'có dấu', 'a b c', '-abc', 'x'.repeat(33), 5]) {
    denied(await post('/api/users', { username, role: 'viewer' }, ADMIN), 400, 'invalid_username');
  }
  denied(await post('/api/users', { username: 'hop-le', role: 'root' }, ADMIN), 400, 'invalid_role');
  denied(await post('/api/users', { username: u.username.toUpperCase(), role: 'viewer' }, ADMIN), 409, 'username_taken');
  denied(await put(`/api/users/${u.id}`, { role: 'constructor' }, ADMIN), 400, 'invalid_role');
  denied(await put(`/api/users/${u.id}`, { disabled: 'co' }, ADMIN), 400, 'bad_request');
  denied(await put('/api/users/khong-phai-uuid', { role: 'viewer' }, ADMIN), 404, 'user_not_found');
});

test('luôn còn ít nhất một quản trị: không tự khóa mình; hai người khóa nhau cùng lúc chỉ một người được', async () => {
  const me = (await call('/api/auth/session', { token: ADMIN })).data.user;
  denied(await put(`/api/users/${me.id}`, { disabled: true }, ADMIN), 409, 'own_account');
  denied(await put(`/api/users/${me.id}`, { role: 'viewer' }, ADMIN), 409, 'own_account');
  denied(await post(`/api/users/${me.id}/reset-password`, {}, ADMIN), 409, 'own_password');
  for (let i = 0; i < 5; i++) {
    const a = await readyUser('admin');
    const b = await readyUser('admin');
    const rs = await Promise.all([put(`/api/users/${b.id}`, { role: 'viewer' }, a.token), put(`/api/users/${a.id}`, { role: 'viewer' }, b.token)]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 403]);
    const left = await master.query("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND NOT disabled AND id = ANY($1)", [[a.id, b.id]]);
    assert.equal(left[0].n, 1);
    await master.query('DELETE FROM users WHERE id = ANY($1)', [[a.id, b.id]]);
  }
});

test('yêu cầu ghi từ trang web khác bị chặn', async () => {
  for (const headers of [{ origin: 'https://evil.example.com' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) {
    denied(await post('/api/users', { username: 'ke-la', role: 'admin' }, ADMIN, headers), 403, 'cross_site');
    denied(await post('/api/auth/login', { username: 'admin', password: 'x' }, null, headers), 403, 'cross_site');
  }
  denied(await post('/api/users', {}, ADMIN, { origin: base, 'sec-fetch-site': 'same-origin' }), 400, 'invalid_username');
});

const ID = '00000000-0000-4000-8000-000000000000';
const ROUTES = {
  public: ['GET /api/health', 'GET /api/auth/session', 'POST /api/auth/login', 'POST /api/auth/dev-login', 'POST /api/enroll', 'GET /api/agent/releases/:version'],
  signedIn: ['POST /api/auth/logout', 'POST /api/auth/password'],
  viewer: ['GET /api/state', 'GET /api/jobs/:id', 'GET /api/releases', 'GET /api/workflows'],
  operator: [
    'POST /api/jobs', 'POST /api/batches', 'POST /api/workflows', 'PUT /api/workflows/:id', 'DELETE /api/workflows/:id',
    'POST /api/schedules', 'PUT /api/schedules/:id', 'DELETE /api/schedules/:id', 'POST /api/schedules/:id/run', 'POST /api/schedules/:id/pause', 'POST /api/schedules/:id/resume',
  ],
  admin: [
    'POST /api/jobs/clear', 'POST /api/enroll-tokens', 'POST /api/agents/:id/revoke', 'GET /api/audit',
    'POST /api/releases', 'PUT /api/releases/:version/note', 'POST /api/releases/:version/rollout', 'DELETE /api/releases/:version',
    'POST /api/agents/:id/update/cancel', 'POST /api/agents/:id/update/retry',
    'GET /api/users', 'POST /api/users', 'PUT /api/users/:id', 'POST /api/users/:id/reset-password',
    'GET /api/sources', 'PUT /api/sources/account', 'GET /api/sources/:id', 'POST /api/sources/inspect', 'POST /api/sources', 'POST /api/sources/:id/sync', 'DELETE /api/sources/:id',
  ],
};

test('bảng quyền dưới đây kể đủ mọi API có trong mã nguồn', () => {
  const dir = path.join(ROOT, 'apps', 'master', 'src', 'modules');
  const found = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.controller.ts')).flatMap((f) => {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const prefix = /@Controller\('([^']*)'\)/.exec(src)[1];
    return [...src.matchAll(/@(Get|Post|Put|Patch|Delete|All)\((?:'([^']*)')?\)/g)].map((m) => `${m[1].toUpperCase()} /${prefix}${m[2] ? `/${m[2]}` : ''}`);
  });
  assert.deepEqual(found.sort(), Object.values(ROUTES).flat().sort());
});

test('ma trận quyền: mỗi vai trò chỉ gọi được đúng API của mình', async () => {
  const tokens = { viewer: (await readyUser('viewer')).token, operator: (await readyUser('operator')).token, admin: ADMIN };
  const rank = ['viewer', 'operator', 'admin'];
  for (const need of rank) {
    for (const route of ROUTES[need]) {
      const [method, p] = route.replace(':id', ID).replace(':version', '9.9.9').split(' ');
      const body = method === 'GET' || method === 'DELETE' ? undefined : {};
      denied(await call(p, { method, body }), 401, 'unauthorized');
      for (const role of rank) {
        const r = await call(p, { method, body, token: tokens[role] });
        const allowed = rank.indexOf(role) >= rank.indexOf(need);
        assert.equal(r.data?.error === 'forbidden', !allowed, `${role} ${route}: ${r.status} ${r.data?.error}`);
        assert.ok(r.status < 500 && r.status !== 401, `${role} ${route}: ${r.status}`);
      }
    }
  }
});

test('không lộ mật khẩu hay mã băm qua API, nhật ký; database không giữ mật khẩu và token phiên dạng rõ', async () => {
  const u = await readyUser('operator');
  const texts = await Promise.all(['/api/users', '/api/audit', '/api/state', '/api/auth/session'].map((p) => call(p, { token: ADMIN }).then((r) => r.text)));
  const stored = JSON.stringify(await master.query('SELECT * FROM users u LEFT JOIN sessions s ON s.user_id = u.id'));
  for (const secret of [u.temp, PASS, u.token]) {
    for (const t of [...texts, stored]) assert.ok(!t.includes(secret));
  }
  for (const t of texts) assert.doesNotMatch(t, /argon2|passwordHash|tokenHash/);
  assert.match(stored, /\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
});

test('nhật ký và lịch ghi đúng người làm', async () => {
  const u = await readyUser('operator');
  await login(u.username, 'sai');
  const rows = (await call('/api/audit', { token: ADMIN })).data;
  const mine = rows.filter((r) => r.actor === `user:${u.username}`).map((r) => r.action);
  for (const a of ['auth.login', 'auth.password_change', 'auth.login_failed']) assert.ok(mine.includes(a), a);
  assert.ok(rows.some((r) => r.actor === 'user:admin' && r.action === 'user.create' && r.detail.username === u.username));
});

test('dò mật khẩu qua API bị chặn, kể cả khi sau đó nhập đúng', async () => {
  const u = await newUser();
  for (let i = 0; i < 5; i++) denied(await login(u.username, 'sai'), 401, 'invalid_login');
  denied(await login(u.username, u.temp), 429, 'too_many_attempts');
});

test('chống dò: chờ lâu dần, đăng nhập đúng thì xóa đếm, người khác IP khác không bị ảnh hưởng', () => {
  let now = 1_000_000;
  const t = new LoginThrottle(() => now);
  const blocked = (u, ip) => {
    try {
      t.begin(u, ip);
      return false;
    } catch (e) {
      assert.equal(e.code ?? e.error, 'too_many_attempts');
      return true;
    }
  };
  for (let i = 0; i < 4; i++) assert.equal(blocked('an', 'ip1'), false);
  t.begin('an', 'ip1')();
  for (let i = 0; i < 5; i++) assert.equal(blocked('an', 'ip1'), false);
  assert.equal(blocked('an', 'ip1'), true);
  assert.equal(blocked('an', 'ip2'), false);
  assert.equal(blocked('binh', 'ip1'), false);
  now += 31_000;
  assert.equal(blocked('an', 'ip1'), false);
  now += 31_000;
  assert.equal(blocked('an', 'ip1'), true);
  now += 30_000;
  assert.equal(blocked('an', 'ip1'), false);
  now += 61 * 60_000;
  for (let i = 0; i < 5; i++) assert.equal(blocked('an', 'ip1'), false);
});

test('lệnh trên máy Master: tạo quản trị đầu tiên, đặt lại mật khẩu và mở khóa', async () => {
  const url = await testDatabase('user-cli');
  const cli = async (...args) => {
    const r = await promisify(execFile)(process.execPath, [path.join(ROOT, 'apps/master/dist/users-cli.js'), ...args], { env: { ...process.env, DATABASE_URL: url } }).catch((e) => e);
    return { code: r.code ?? 0, out: r.stdout + r.stderr, password: /Mật khẩu tạm:\s+(\S+)/.exec(r.stdout)?.[1] };
  };
  const made = await cli('create', 'sep');
  assert.equal(made.code, 0, made.out);
  assert.match(made.out, /admin/);
  assert.equal((await cli('create', 'sep')).code, 1);
  assert.equal((await cli('reset', 'khong-co')).code, 1);
  assert.equal((await cli('create')).code, 1);
  const reset = await cli('reset', 'sep');
  assert.ok(reset.password && reset.password !== made.password);

  const m = createMaster({ port: 0, host: '127.0.0.1', dataDir: path.join(dataDir, 'cli'), databaseUrl: url, log: () => {} });
  await m.start();
  try {
    const signIn = (password) => fetch(`http://127.0.0.1:${m.port}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'sep', password }) });
    assert.equal((await signIn(made.password)).status, 401);
    assert.equal((await signIn(reset.password)).status, 200);
  } finally {
    await m.stop();
  }
});

test('database trống: giao diện biết cần tạo tài khoản đầu tiên', async () => {
  const m = createMaster({ port: 0, host: '127.0.0.1', dataDir: path.join(dataDir, 'trong'), log: () => {} });
  await m.start();
  try {
    const s = () => fetch(`http://127.0.0.1:${m.port}/api/auth/session`).then((r) => r.json());
    assert.equal((await s()).needsSetup, true);
    await seedSession(await testDatabase(path.resolve(dataDir, 'trong')), { username: 'sep', token: 'x' });
    assert.equal((await s()).needsSetup, false);
  } finally {
    await m.stop();
  }
});
