import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from './helpers/master.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';

const ADMIN = 'test-admin-token';
const USER = 'TAIKHOANGIA02';
const PASS = 'MatKhauGia#Dot88';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-${p}-`));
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
let dataDir;
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', cookie: `winfleet_session=${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const runs = [];
const fakeTask = (type, ms) => ({
  timeoutMs: 5000,
  async run(params) {
    const r = { type, start: Date.now(), end: 0, gotPassword: params.password === PASS };
    runs.push(r);
    await sleep(ms);
    r.end = Date.now();
    return { status: 'ok', data: { fake: true } };
  },
});
const FAKE_TASKS = {
  'app.playwin.login': fakeTask('app.playwin.login', 300),
  'web.viva88.credit': fakeTask('web.viva88.credit', 300),
};

const agents = [];
async function newAgent(name, tasks = FAKE_TASKS) {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { label: name } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name, dir });
  const agent = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, tasks });
  agents.push(agent);
  agent.start();
  await waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId)?.online);
  return { agent, id: cfg.agentId };
}
const agentState = async (id) => (await api('/api/state')).body.agents.find((a) => a.id === id);
const waitBatchDone = (batchId) =>
  waitFor(async () => {
    const jobs = (await api('/api/state')).body.jobs.filter((j) => j.batchId === batchId);
    return jobs.length && jobs.every((j) => ['ok', 'fail', 'needs_human', 'expired'].includes(j.status)) ? jobs : null;
  });
const login = (type, extra = {}) => ({ type, params: { username: USER, password: PASS, ...extra } });

before(async () => {
  dataDir = mkdtemp('master');
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});

after(async () => {
  for (const a of agents) a.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('mẫu công việc: tạo, sửa, xóa; không lưu mật khẩu', async () => {
  const c = await api('/api/workflows', {
    method: 'POST',
    body: { name: 'Sáng thứ hai', steps: [login('app.playwin.login', { dryRun: true }), login('web.viva88.credit')] },
  });
  assert.equal(c.status, 201);
  assert.deepEqual(c.body.steps, [
    { type: 'app.playwin.login', params: { username: USER, dryRun: true } },
    { type: 'web.viva88.credit', params: { username: USER } },
  ]);
  const raw = JSON.stringify(await master.query('SELECT * FROM workflows'));
  assert.ok(!raw.includes(PASS), 'mật khẩu bị lưu vào DB');

  assert.equal((await api('/api/workflows', { method: 'POST', body: { name: 'Sáng thứ hai', steps: [{ type: 'net.mac.read' }] } })).status, 409);
  const u = await api(`/api/workflows/${c.body.id}`, { method: 'PUT', body: { name: 'Sáng thứ ba', steps: [{ type: 'net.mac.read' }] } });
  assert.equal(u.status, 200);
  assert.equal(u.body.name, 'Sáng thứ ba');
  assert.equal((await api('/api/state')).body.workflows.length, 1);

  assert.equal((await api(`/api/workflows/${c.body.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api('/api/workflows')).body.length, 0);
});

test('mẫu công việc: từ chối tên rỗng, loại tác vụ lạ, quá 10 việc', async () => {
  assert.equal((await api('/api/workflows', { method: 'POST', body: { name: '', steps: [{ type: 'net.mac.read' }] } })).status, 400);
  assert.equal((await api('/api/workflows', { method: 'POST', body: { name: 'x', steps: [{ type: 'shell.exec' }] } })).status, 400);
  const many = Array.from({ length: 11 }, () => ({ type: 'net.mac.read' }));
  assert.equal((await api('/api/workflows', { method: 'POST', body: { name: 'x', steps: many } })).status, 400);
  assert.equal((await api('/api/workflows', { method: 'POST', body: { name: 'x', steps: [] } })).status, 400);
});

test('giao đợt: việc khác loại chạy song song, agent bận rồi về rảnh, mật khẩu không vào DB', async () => {
  const { id } = await newAgent('SRV-SONGSONG');
  assert.equal((await agentState(id)).idle, true);
  runs.length = 0;
  const r = await api('/api/batches', {
    method: 'POST',
    body: { agentId: id, name: 'Đợt thử', steps: [login('app.playwin.login'), login('web.viva88.credit')] },
  });
  assert.equal(r.status, 201);
  assert.equal(r.body.jobs.length, 2);
  assert.ok(r.body.jobs.every((j) => j.batchId === r.body.batchId && j.batchName === 'Đợt thử'));

  const busy = await agentState(id);
  assert.equal(busy.idle, false);
  assert.equal(busy.activeJobs, 2);
  const again = await api('/api/batches', { method: 'POST', body: { agentId: id, steps: [login('web.viva88.credit')] } });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'agent_busy');

  const jobs = await waitBatchDone(r.body.batchId);
  assert.ok(jobs.every((j) => j.status === 'ok'));
  assert.equal(runs.length, 2);
  assert.ok(runs.every((x) => x.gotPassword), 'agent phải nhận được mật khẩu');
  const [a, b] = runs;
  assert.ok(a.start < b.end && b.start < a.end, 'hai việc khác loại phải chạy chồng thời gian');
  await waitFor(async () => (await agentState(id)).idle);

  const raw = JSON.stringify(await master.query('SELECT * FROM jobs'));
  assert.ok(!raw.includes(PASS), 'mật khẩu bị lưu vào DB');
});

test('giao đợt: hai việc cùng loại chạy lần lượt', async () => {
  const { id } = await newAgent('SRV-CUNGLOAI');
  runs.length = 0;
  const r = await api('/api/batches', {
    method: 'POST',
    body: { agentId: id, steps: [login('web.viva88.credit'), login('web.viva88.credit', { dryRun: true })] },
  });
  assert.equal(r.status, 201);
  assert.match(r.body.name, /^Đợt /);
  await waitBatchDone(r.body.batchId);
  assert.equal(runs.length, 2);
  const [a, b] = runs.sort((x, y) => x.start - y.start);
  assert.ok(b.start >= a.end, 'hai việc cùng loại không được chạy chồng nhau');
});

test('batch: different tasks of the same app never overlap', async () => {
  const sameApp = Object.fromEntries(Object.entries(FAKE_TASKS).map(([type, task]) => [type, { ...task, app: 'same-app' }]));
  const { id } = await newAgent('SRV-SAMEAPP', sameApp);
  runs.length = 0;
  const r = await api('/api/batches', { method: 'POST', body: { agentId: id, steps: [login('app.playwin.login'), login('web.viva88.credit')] } });
  assert.equal(r.status, 201);
  await waitBatchDone(r.body.batchId);
  const [a, b] = runs.sort((x, y) => x.start - y.start);
  assert.ok(b.start >= a.end, 'two tasks of one app must run one after the other');
});

test('giao đợt: từ chối agent offline, thiếu năng lực, tham số sai (không tạo job nào)', async () => {
  const { agent, id } = await newAgent('SRV-THIEU', { 'web.viva88.credit': FAKE_TASKS['web.viva88.credit'] });
  const before = (await master.query('SELECT COUNT(*)::int AS n FROM jobs'))[0].n;

  const missing = await api('/api/batches', {
    method: 'POST',
    body: { agentId: id, steps: [login('web.viva88.credit'), login('app.playwin.login')] },
  });
  assert.equal(missing.status, 409);
  assert.equal(missing.body.error, 'unsupported_by_agent');

  const bad = await api('/api/batches', { method: 'POST', body: { agentId: id, steps: [login('web.viva88.credit'), { type: 'web.viva88.credit', params: {} }] } });
  assert.equal(bad.status, 400);

  agent.stop();
  await waitFor(async () => !(await agentState(id)).online);
  const off = await api('/api/batches', { method: 'POST', body: { agentId: id, steps: [login('web.viva88.credit')] } });
  assert.equal(off.status, 409);
  assert.equal(off.body.error, 'agent_offline');

  assert.equal((await master.query('SELECT COUNT(*)::int AS n FROM jobs'))[0].n, before, 'không được tạo job khi đợt bị từ chối');
});

test('làm mới: xóa job đã kết thúc, giữ job đang chờ, ghi audit', async () => {
  const { agent, id } = await newAgent('SRV-CHO');
  agent.stop();
  await waitFor(async () => !(await agentState(id)).online);
  const pending = await api('/api/jobs', { method: 'POST', body: { agentId: id, type: 'web.viva88.credit', params: { username: USER, password: PASS } } });
  assert.equal(pending.status, 201);

  const finished = (await master.query("SELECT COUNT(*)::int AS n FROM jobs WHERE status IN ('ok','fail','needs_human','expired')"))[0].n;
  assert.ok(finished > 0);
  const r = await api('/api/jobs/clear', { method: 'POST' });
  assert.equal(r.status, 200);
  assert.equal(r.body.deleted, finished);

  const left = (await api('/api/state')).body.jobs;
  assert.deepEqual(left.map((j) => j.id), [pending.body.id]);
  assert.equal((await master.query('SELECT COUNT(*)::int AS n FROM batches'))[0].n, 0, 'đợt rỗng phải bị xóa');
  const audit = (await api('/api/audit')).body;
  assert.ok(audit.some((a) => a.action === 'jobs.clear'));
});
