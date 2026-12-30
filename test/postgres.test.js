import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { WebSocket } from 'ws';
import { dataSourceOptions } from '../apps/master/dist/database/data-source-options.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { createMaster, query, testDatabase } from './helpers/master.js';

const ADMIN = 'test-admin-token';
const TYPE = 'web.viva88.credit';
const PASS = 'MatKhauGia#Pg55';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-pg-${p}-`));
  tmp.push(d);
  return d;
};
const sockets = [];
let master;
let base;
let dataDir;

const api = async (p, method = 'GET', body) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', cookie: `winfleet_session=${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
async function waitFor(fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor: quá thời gian');
    await sleep(20);
  }
}
async function rawAgent(name) {
  const { body } = await api('/api/enroll-tokens', 'POST', { name });
  const cfg = await enroll({ masterUrl: base, token: body.token, dir: mkdtemp('agent') });
  const connect = async () => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/agent');
    const got = [];
    const closed = new Promise((r) => ws.on('close', (code) => r(code)));
    ws.on('message', (raw) => got.push(JSON.parse(raw.toString())));
    await new Promise((r) => ws.on('open', r));
    sockets.push(ws);
    const send = (m) => ws.send(JSON.stringify(m));
    send({ t: 'hello', v: 1, agentId: cfg.agentId, secret: cfg.secret, version: '0.5.0', capabilities: [TYPE, 'net.mac.read'] });
    return { ws, got, send, closed, jobs: () => got.filter((m) => m.t === 'job') };
  };
  return { id: cfg.agentId, connect };
}
const step = () => ({ type: TYPE, params: { username: 'TAIKHOANGIA', password: PASS } });

before(async () => {
  dataDir = mkdtemp('master');
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, heartbeatMs: 5000, sweepMs: 100, scheduleTickMs: 20, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});
after(async () => {
  for (const s of sockets) s.terminate();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('migration khớp với entity, hoàn tác và chạy lại được', async () => {
  const url = await testDatabase('migration');
  const ds = await new DataSource(dataSourceOptions(url)).initialize();
  try {
    const diff = await ds.driver.createSchemaBuilder().log();
    assert.deepEqual(diff.upQueries.map((q) => q.query), []);
    for (const _ of ds.migrations) await ds.undoLastMigration();
    assert.deepEqual((await query(url, "SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).map((r) => r.tablename), ['migrations']);
    await ds.runMigrations();
  } finally {
    await ds.destroy();
  }
});

test('giao nhiều đợt cùng lúc cho một agent: chỉ một đợt được nhận', async () => {
  const a = await rawAgent('PG-DOT');
  const c = await a.connect();
  await waitFor(() => c.got.some((m) => m.t === 'welcome'));
  const rs = await Promise.all(Array.from({ length: 8 }, () => api('/api/batches', 'POST', { agentId: a.id, steps: [step()] })));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.ok(rs.filter((r) => r.status !== 201).every((r) => r.body.error === 'agent_busy'));
  await waitFor(() => c.jobs().length);
  await sleep(100);
  assert.equal(c.jobs().length, 1);
  assert.equal(c.jobs()[0].job.params.password, PASS);
});

test('lịch đến giờ trong lúc bấm "Chạy ngay" nhiều lần: chỉ giao một đợt', async () => {
  const a = await rawAgent('PG-LICH');
  const c = await a.connect();
  await waitFor(() => c.got.some((m) => m.t === 'welcome'));
  const s = (await api('/api/schedules', 'POST', { name: 'Lịch đua', agentId: a.id, rule: { kind: 'daily', time: '11:00' }, steps: [step()] })).body;
  await Promise.all([
    master.query('UPDATE schedules SET next_run_at = now() WHERE id = $1', [s.id]),
    ...Array.from({ length: 5 }, () => api(`/api/schedules/${s.id}/run`, 'POST', {})),
  ]);
  await sleep(300);
  assert.equal((await master.query('SELECT id FROM batches WHERE schedule_id = $1', [s.id])).length, 1);
  assert.equal(c.jobs().length, 1);
});

test('dùng một mã enroll nhiều lần cùng lúc: chỉ tạo một agent', async () => {
  const { body } = await api('/api/enroll-tokens', 'POST', { name: 'PG-ENROLL' });
  const rs = await Promise.all(Array.from({ length: 6 }, () => api('/api/enroll', 'POST', { token: body.token })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 401, 401, 401, 401, 401]);
});

test('hai mã cùng tên enroll cùng lúc: một agent, mã còn lại không bị mất', async () => {
  const mk = async () => (await api('/api/enroll-tokens', 'POST', { name: 'PG-TRÙNG' })).body.token;
  const tokens = [await mk(), await mk()];
  const rs = await Promise.all(tokens.map((token) => api('/api/enroll', 'POST', { token })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
  assert.equal(rs.find((r) => r.status === 409).body.error, 'agent_name_taken');
  assert.equal((await master.query("SELECT 1 FROM enroll_tokens WHERE label = 'PG-TRÙNG' AND used_at IS NULL")).length, 1);
  assert.equal((await api('/api/enroll-tokens', 'POST', { name: 'pg-trùng' })).body.error, 'agent_name_taken');
});

test('tin gửi dồn dập được xử lý đúng thứ tự; kết quả có ký tự lạ vẫn lưu được', async () => {
  const a = await rawAgent('PG-THUTU');
  const job = (await api('/api/jobs', 'POST', { agentId: a.id, type: 'net.mac.read' })).body;
  const c = await a.connect();
  c.send({ t: 'ack', jobId: job.id });
  c.send({ t: 'result', jobId: job.id, status: 'ok', data: { text: 'a\u0000b\ud800c' }, startedAt: 1e300 });
  c.send({ t: 'result', jobId: job.id, status: 'fail', error: 'gửi lại' });
  c.send({ t: 'result', jobId: 'khong-phai-uuid', status: 'ok' });
  await waitFor(() => c.got.filter((m) => m.t === 'result_ack').length === 3);
  const j = (await api(`/api/jobs/${job.id}`)).body;
  assert.equal(j.status, 'ok');
  assert.equal(j.result.text, 'ab\ufffdc');
  assert.equal(c.got[0].t, 'welcome');
});

test('nối lại nhiều lần cùng lúc: chỉ còn một kết nối; thu hồi thì đóng ngay và không nối lại được', async () => {
  const a = await rawAgent('PG-NOI');
  const cs = await Promise.all([a.connect(), a.connect(), a.connect()]);
  await sleep(300);
  assert.equal(cs.filter((c) => c.ws.readyState === WebSocket.OPEN).length, 1);
  const agent = async () => (await api('/api/state')).body.agents.find((x) => x.id === a.id);
  assert.equal((await agent()).online, true);
  const open = cs.find((c) => c.ws.readyState === WebSocket.OPEN);
  assert.equal((await api(`/api/agents/${a.id}/revoke`, 'POST', {})).status, 200);
  assert.equal(await open.closed, 4007);
  assert.equal(await (await a.connect()).closed, 4007);
  assert.equal((await agent()).online, false);
});

test('Master thứ hai trên cùng cơ sở dữ liệu bị từ chối', async () => {
  const second = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, log: silent });
  await assert.rejects(second.start(), /Đã có Master khác đang chạy/);
  assert.equal((await api('/api/state')).status, 200);
});

test('API: thân yêu cầu sai, quá lớn, id lạ đều trả lỗi rõ, không lỗi 500', async () => {
  const raw = (body) => fetch(base + '/api/jobs', { method: 'POST', headers: { cookie: `winfleet_session=${ADMIN}` }, body });
  assert.equal((await (await raw('{sai')).json()).error, 'bad_json');
  assert.equal((await raw('[1]')).status, 400);
  assert.equal((await raw(JSON.stringify({ x: 'a'.repeat(200_000) }))).status, 413);
  assert.equal((await api('/api/jobs', 'POST', { agentId: 'x' })).body.error, 'agent_not_found');
  assert.equal((await api('/api/jobs/x')).status, 404);
  assert.equal((await api('/api/schedules/x', 'DELETE')).status, 404);
  assert.equal((await api('/api/workflows/x', 'DELETE')).status, 404);
  assert.equal((await api('/api/agents/x/revoke', 'POST', {})).status, 404);
  const res = await fetch(base + '/api/state');
  assert.equal(res.status, 401);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('PostgreSQL ngắt hết kết nối: Master tự nối lại, giữ quyền điều phối, agent làm việc tiếp', async () => {
  const a = await rawAgent('PG-RỚT');
  const c = await a.connect();
  await waitFor(() => c.got.some((m) => m.t === 'welcome'));
  await master.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
  const lockHeld = async () => (await master.query("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).length === 1;
  await waitFor(lockHeld);
  await waitFor(async () => (await api('/api/state')).status === 200);
  assert.equal((await api('/api/batches', 'POST', { agentId: a.id, steps: [step()] })).status, 201);
  await waitFor(() => c.jobs().length === 1);
});
