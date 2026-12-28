import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';
import { createSecretBox, nextRun, validateRule } from '../apps/master/src/schedules.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';

const ADMIN = 'test-admin-token';
const USER = 'TAIKHOANGIA03';
const PASS = 'MatKhauGia#Lich77';
const TYPE = 'web.viva88.credit';
const MIN = 60_000;
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const vn = (s) => Date.parse(`${s}:00+07:00`);
const inZone = (tz, fn) => {
  const old = process.env.TZ;
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
};
const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-sch-${p}-`));
  tmp.push(d);
  return d;
};
async function waitFor(fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor: quá thời gian');
    await sleep(25);
  }
}

let master;
let base;
let port = 0;
let dataDir;
const agents = [];
const runs = [];
let taskMs = 20;
const tasks = {
  [TYPE]: {
    timeoutMs: 5000,
    async run(p) {
      runs.push(p);
      await sleep(taskMs);
      return { status: 'ok', data: { fake: true } };
    },
  },
};
const api = async (p, method = 'GET', body) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
async function startMaster() {
  master = createMaster({ port, host: '127.0.0.1', dataDir, adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, scheduleTickMs: 30, log: silent });
  await master.start();
  port = master.port;
  base = `http://127.0.0.1:${port}`;
}
async function newAgent(name, { start = true } = {}) {
  const { body } = await api('/api/enroll-tokens', 'POST', { name });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name, dir });
  const make = () => {
    const a = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, tasks, health: false });
    agents.push(a);
    a.start();
    return a;
  };
  const online = (v) => waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId).online === v);
  const agent = make();
  await online(true);
  if (!start) {
    agent.stop();
    await online(false);
  }
  return { id: cfg.agentId, agent, make, online };
}
const step = (extra = {}) => ({ type: TYPE, params: { username: USER, password: PASS }, ...extra });
const create = async (agentId, extra = {}) => {
  const r = await api('/api/schedules', 'POST', { name: 'Lịch thử', agentId, rule: { kind: 'daily', time: '11:00' }, steps: [step()], ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
};
const get = async (id) => (await api('/api/state')).body.schedules.find((s) => s.id === id);
const setDue = (id, ts) => master.db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(ts, id);
const batches = (id) => master.db.prepare('SELECT * FROM batches WHERE schedule_id = ?').all(id);

before(async () => {
  dataDir = mkdtemp('master');
  await startMaster();
});
after(async () => {
  for (const a of agents) a.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('tính lần chạy tới: máy Master ở Việt Nam', () => inZone('Asia/Ho_Chi_Minh', () => {
  const daily = { kind: 'daily', time: '11:00' };
  assert.equal(nextRun(daily, vn('2026-12-28T10:59')), vn('2026-12-28T11:00'));
  assert.equal(nextRun(daily, vn('2026-12-28T11:00')), vn('2026-12-29T11:00'));
  assert.equal(nextRun({ kind: 'daily', time: '00:30' }, vn('2026-12-31T23:50')), vn('2027-01-01T00:30'));
  const weekly = { kind: 'weekly', time: '06:00', days: [1, 7] };
  assert.equal(nextRun(weekly, vn('2026-12-28T06:00')), vn('2027-01-03T06:00'));
  assert.equal(nextRun(weekly, vn('2027-01-03T06:00')), vn('2027-01-04T06:00'));
  assert.equal(nextRun({ kind: 'weekly', time: '06:00', days: [1] }, vn('2026-12-28T06:00')), vn('2027-01-04T06:00'));
  assert.equal(nextRun({ kind: 'once', date: '2026-12-28', time: '11:00' }, vn('2026-12-28T11:00')), null);
}));

test('tính lần chạy tới: theo múi giờ của máy Master, đúng cả khi đổi giờ mùa hè', () => {
  const daily = { kind: 'daily', time: '11:00' };
  const at = (tz, rule, after) => inZone(tz, () => new Date(nextRun(rule, Date.parse(after))).toISOString());
  assert.equal(at('Asia/Shanghai', { kind: 'once', date: '2026-12-28', time: '17:01' }, '2026-12-28T09:00:00Z'), '2026-12-28T09:01:00.000Z');
  assert.equal(at('Asia/Shanghai', daily, '2026-12-27T20:00:00Z'), '2026-12-28T03:00:00.000Z');
  assert.equal(at('America/New_York', daily, '2027-03-13T16:00:00Z'), '2027-03-14T15:00:00.000Z');
  assert.equal(at('America/New_York', { kind: 'weekly', time: '22:00', days: [7] }, '2027-01-04T01:00:00Z'), '2027-01-04T03:00:00.000Z');
});

test('kiểm tra kiểu lịch', () => {
  assert.equal(validateRule({ kind: 'once', date: '2026-02-30', time: '10:00' }).ok, false);
  assert.equal(validateRule({ kind: 'daily', time: '24:00' }).ok, false);
  assert.equal(validateRule({ kind: 'weekly', time: '10:00', days: [] }).ok, false);
  assert.equal(validateRule({ kind: 'weekly', time: '10:00', days: [8] }).ok, false);
  assert.deepEqual(validateRule({ kind: 'weekly', time: '10:00', days: [5, 1, 5], x: 1 }).rule, { kind: 'weekly', time: '10:00', days: [1, 5] });
});

test('hộp khóa: mở đúng, sửa dữ liệu hoặc đổi lịch thì không mở được', () => {
  const dir = mkdtemp('key');
  const sealed = createSecretBox(dir).seal('a', [{ password: PASS }]);
  assert.deepEqual(createSecretBox(dir).open('a', sealed), [{ password: PASS }]);
  assert.throws(() => createSecretBox(dir).open('b', sealed));
  const b = Buffer.from(sealed, 'base64');
  b[b.length - 1] ^= 1;
  assert.throws(() => createSecretBox(dir).open('a', b.toString('base64')));
});

test('đến giờ: giao đúng một lần, agent nhận mật khẩu, mật khẩu không lộ ở API, DB, nhật ký', async () => {
  const { id } = await newAgent('SCH-1');
  const s = await create(id);
  runs.length = 0;
  const due = Date.now() - 1000;
  setDue(s.id, due);
  await waitFor(async () => (await get(s.id)).last?.jobs.ok === 1);
  await sleep(150);
  assert.equal(batches(s.id).length, 1);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].password, PASS);
  const v = await get(s.id);
  assert.equal(v.enabled, true);
  assert.equal(v.last.dueAt, due);
  assert.ok(v.nextRunAt > Date.now());
  const job = (await api('/api/state')).body.jobs.find((j) => j.scheduleId === s.id);
  assert.equal(job.batchName, 'Lịch thử');
  assert.ok(!JSON.stringify((await api('/api/state')).body).includes(PASS));
  for (const t of ['schedules', 'jobs', 'audit', 'batches']) assert.ok(!JSON.stringify(master.db.prepare(`SELECT * FROM ${t}`).all()).includes(PASS), t);
});

test('lịch một lần: chạy xong thì tắt; thời điểm đã qua thì từ chối', async () => {
  const { id } = await newAgent('SCH-2');
  const past = await api('/api/schedules', 'POST', { name: 'x', agentId: id, rule: { kind: 'once', date: '2020-01-01', time: '10:00' }, steps: [step()] });
  assert.equal(past.body.error, 'schedule_past');
  const s = await create(id, { rule: { kind: 'once', date: '2099-01-01', time: '10:00' } });
  master.db.prepare('UPDATE schedules SET rule = ?, next_run_at = ? WHERE id = ?').run(JSON.stringify({ kind: 'once', date: '2020-01-01', time: '10:00' }), Date.now(), s.id);
  await waitFor(async () => (await get(s.id)).last?.jobs.ok === 1);
  const v = await get(s.id);
  assert.equal(v.enabled, false);
  assert.equal(v.nextRunAt, null);
  assert.equal(v.pauseReason, null);
});

test('agent offline: chờ trong hạn, nối lại thì giao', async () => {
  const a = await newAgent('SCH-3', { start: false });
  const s = await create(a.id);
  setDue(s.id, Date.now() - 1000);
  await sleep(150);
  const v = await get(s.id);
  assert.equal(v.waiting, true);
  assert.equal(v.waitingFor, 'agent_offline');
  assert.equal(batches(s.id).length, 0);
  a.make();
  await waitFor(async () => (await get(s.id)).last?.jobs.ok === 1);
  assert.equal(batches(s.id).length, 1);
});

test('hai lịch cùng giờ cùng agent: lịch sau chờ lịch trước xong', async () => {
  const { id } = await newAgent('SCH-4');
  const a = await create(id, { name: 'A' });
  const b = await create(id, { name: 'B' });
  taskMs = 200;
  const due = Date.now();
  master.db.exec('BEGIN');
  setDue(a.id, due - 2);
  setDue(b.id, due - 1);
  master.db.exec('COMMIT');
  await waitFor(async () => (await get(a.id)).last);
  assert.equal((await get(b.id)).waitingFor, 'agent_busy');
  await waitFor(async () => (await get(b.id)).last?.jobs.ok === 1);
  taskMs = 20;
});

test('quá thời gian chờ: ghi bị lỡ, không chạy bù, tính lần tới', async () => {
  const a = await newAgent('SCH-5', { start: false });
  const s = await create(a.id);
  const due = Date.now() - 16 * MIN;
  setDue(s.id, due);
  const v = await waitFor(async () => {
    const x = await get(s.id);
    return x.last ? x : null;
  });
  assert.equal(v.last.state, 'missed');
  assert.equal(v.last.dueAt, due);
  assert.ok(v.nextRunAt > due);
  assert.equal(batches(s.id).length, 0);
  assert.ok((await api('/api/audit')).body.some((x) => x.action === 'schedule.missed' && x.detail.scheduleId === s.id));
});

test('Master khởi động lại: lịch và mật khẩu còn, lượt trong hạn vẫn chạy; lỡ lâu thì ghi master_off', async () => {
  const a = await newAgent('SCH-6');
  const s = await create(a.id);
  const old = await create(a.id, { name: 'Lỡ' });
  runs.length = 0;
  await master.stop();
  const { openDb } = await import('../apps/master/src/db.js');
  const db = openDb(dataDir);
  db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(Date.now() - 5 * MIN, s.id);
  db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?').run(Date.now() - 30 * MIN, old.id);
  db.close();
  await startMaster();
  await waitFor(async () => (await get(s.id)).last?.jobs.ok === 1);
  assert.equal(batches(s.id).length, 1);
  assert.equal(runs[0].password, PASS);
  const m = await waitFor(async () => {
    const x = await get(old.id);
    return x.last ? x : null;
  });
  assert.equal(m.last.state, 'missed');
  assert.equal(m.last.reason, 'master_off');
});

test('khởi động lại sau khi đổi múi giờ: tính lại lịch, lịch một lần đã qua thì ghi lỡ chứ không chạy', async () => {
  const a = await newAgent('SCH-TZ');
  const daily = await create(a.id);
  const once = await create(a.id, { rule: { kind: 'once', date: '2099-01-01', time: '10:00' } });
  const right = daily.nextRunAt;
  setDue(daily.id, right + 60 * MIN);
  master.db.prepare('UPDATE schedules SET rule = ?, next_run_at = ? WHERE id = ?').run(JSON.stringify({ kind: 'once', date: '2020-01-01', time: '10:00' }), Date.now() + 60 * MIN, once.id);
  await master.stop();
  await startMaster();
  assert.equal((await get(daily.id)).nextRunAt, right);
  const o = await get(once.id);
  assert.equal(o.enabled, false);
  assert.equal(o.last.reason, 'clock_changed');
  assert.equal(batches(once.id).length, 0);
  const { clock } = (await api('/api/state')).body;
  assert.equal(clock.offsetMin, -new Date().getTimezoneOffset());
});

test('tạm dừng, bật lại, chạy ngay, xóa', async () => {
  const { id } = await newAgent('SCH-7');
  const s = await create(id);
  const p = await api(`/api/schedules/${s.id}/pause`, 'POST', {});
  assert.equal(p.body.enabled, false);
  assert.equal(p.body.nextRunAt, null);
  const r = await api(`/api/schedules/${s.id}/run`, 'POST', {});
  assert.equal(r.status, 201);
  await waitFor(async () => (await get(s.id)).last?.jobs.ok === 1);
  assert.equal((await get(s.id)).enabled, false, 'chạy ngay không tự bật lại lịch');
  const on = await api(`/api/schedules/${s.id}/resume`, 'POST', {});
  assert.equal(on.body.enabled, true);
  assert.ok(on.body.nextRunAt > Date.now());
  assert.equal((await api(`/api/schedules/${s.id}`, 'DELETE')).status, 200);
  assert.equal(await get(s.id), undefined);
  assert.equal((await api(`/api/schedules/${s.id}/run`, 'POST', {})).status, 404);
});

test('sửa lịch: giữ mật khẩu cũ khi cùng username, đổi username thì phải nhập lại', async () => {
  const { id } = await newAgent('SCH-8');
  const s = await create(id);
  const put = (params, extra = {}) =>
    api(`/api/schedules/${s.id}`, 'PUT', { name: 'Mới', agentId: id, rule: { kind: 'weekly', time: '09:00', days: [2] }, graceMin: 30, steps: [{ type: TYPE, params, secretFrom: 0 }], ...extra });
  assert.equal((await put({ username: 'KHAC' })).status, 400);
  const ok = await put({ username: USER });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.graceMin, 30);
  runs.length = 0;
  await api(`/api/schedules/${s.id}/run`, 'POST', {});
  await waitFor(() => runs.length === 1);
  assert.equal(runs[0].password, PASS);
  assert.equal((await put({ username: USER }, { graceMin: 0 })).body.error, 'invalid_grace');
});

test('thu hồi agent: lịch tự dừng; không tạo được lịch cho agent đã thu hồi hoặc thiếu năng lực', async () => {
  const { id } = await newAgent('SCH-9');
  const s = await create(id);
  const cap = await api('/api/schedules', 'POST', { name: 'x', agentId: id, rule: { kind: 'daily', time: '10:00' }, steps: [{ type: 'net.mac.read' }] });
  assert.equal(cap.body.error, 'unsupported_by_agent');
  await api(`/api/agents/${id}/revoke`, 'POST', {});
  const v = await get(s.id);
  assert.equal(v.enabled, false);
  assert.equal(v.pauseReason, 'agent_revoked');
  assert.equal((await api(`/api/schedules/${s.id}/resume`, 'POST', {})).body.error, 'agent_revoked');
});

test('mất khóa giải mã: lịch tự dừng, không giao việc thiếu mật khẩu', async () => {
  const { id } = await newAgent('SCH-10');
  const s = await create(id);
  master.db.prepare('UPDATE schedules SET secrets = ? WHERE id = ?').run(Buffer.alloc(40).toString('base64'), s.id);
  setDue(s.id, Date.now());
  await waitFor(async () => (await get(s.id)).pauseReason === 'secret_unreadable');
  assert.equal(batches(s.id).length, 0);
});
