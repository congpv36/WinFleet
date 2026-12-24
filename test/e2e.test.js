import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createMaster } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { generateKeyPair, signJob, verifyJob, normalizeMac } from '@opshub/shared';

const ADMIN = 'test-admin-token';
const silent = () => {};
const FAKE_NICS = {
  Ethernet: [{ address: '10.0.0.5', family: 'IPv4', mac: 'AA:BB:CC:00:00:01', internal: false }],
  'Ethernet 2': [{ address: '10.0.1.5', family: 'IPv4', mac: 'aa:bb:cc:00:00:02', internal: false }],
  Loopback: [{ address: '127.0.0.1', family: 'IPv4', mac: '00:00:00:00:00:00', internal: true }],
};

const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-${p}-`));
  tmp.push(d);
  return d;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const api = async (p, { method = 'GET', body, auth = true } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${ADMIN}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const agents = [];
async function newAgent({ start = true, name = 'SRV-TEST' } = {}) {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { label: name } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name, dir });
  const agent = createAgent({
    dir,
    log: silent,
    reconnectMinMs: 50,
    reconnectMaxMs: 200,
    context: { networkInterfaces: () => FAKE_NICS },
  });
  agents.push(agent);
  if (start) agent.start();
  return { agent, dir, cfg };
}

const jobStatus = async (id) => (await api(`/api/jobs/${id}`)).body;
const waitFinal = (id) =>
  waitFor(async () => {
    const j = await jobStatus(id);
    return ['ok', 'fail', 'needs_human', 'expired'].includes(j.status) ? j : null;
  });

before(async () => {
  master = createMaster({
    port: 0,
    host: '127.0.0.1',
    dataDir: mkdtemp('master'),
    adminToken: ADMIN,
    heartbeatMs: 200,
    sweepMs: 100,
    log: silent,
  });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});

after(async () => {
  for (const a of agents) a.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('enroll, kết nối, chạy net.mac.read và nhận kết quả đúng', async () => {
  const { cfg } = await newAgent({ name: 'SRV-01' });
  await waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId)?.online);

  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read' } });
  assert.equal(created.status, 201);
  const job = await waitFinal(created.body.id);

  assert.equal(job.status, 'ok');
  const names = job.result.adapters.map((a) => a.name);
  assert.deepEqual(names, ['Ethernet', 'Ethernet 2']); // loopback bị loại
  assert.equal(job.result.adapters[0].mac, 'aa:bb:cc:00:00:01'); // chuẩn hóa chữ thường
  assert.deepEqual(job.result.adapters[0].ipv4, ['10.0.0.5']);
});

test('expect: PASS khi đủ MAC, FAIL (status fail) khi thiếu', async () => {
  const { cfg } = await newAgent({ name: 'SRV-02' });
  await waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId)?.online);

  const pass = await api('/api/jobs', {
    method: 'POST',
    body: { agentId: cfg.agentId, type: 'net.mac.read', params: { expect: ['AA-BB-CC-00-00-01', 'aabbcc000002'] } },
  });
  const p = await waitFinal(pass.body.id);
  assert.equal(p.status, 'ok');
  assert.equal(p.result.verdict, 'PASS');

  const fail = await api('/api/jobs', {
    method: 'POST',
    body: { agentId: cfg.agentId, type: 'net.mac.read', params: { expect: ['aa:bb:cc:00:00:99'] } },
  });
  const f = await waitFinal(fail.body.id);
  assert.equal(f.status, 'fail');
  assert.equal(f.result.verdict, 'FAIL');
  assert.deepEqual(f.result.missing, ['aa:bb:cc:00:00:99']);
});

test('agent offline: job nằm hàng đợi rồi chạy khi agent nối lại', async () => {
  const { agent, cfg } = await newAgent({ start: false, name: 'SRV-03' });
  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read' } });
  assert.equal(created.body.status, 'queued');
  await sleep(300);
  assert.equal((await jobStatus(created.body.id)).status, 'queued');

  agent.start();
  const job = await waitFinal(created.body.id);
  assert.equal(job.status, 'ok');
});

test('store-and-forward: kết quả đã lưu được gửi lại và job không bị chạy lần hai', async () => {
  const { agent, dir, cfg } = await newAgent({ start: false, name: 'SRV-04' });
  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read' } });
  const id = created.body.id;

  // Giả lập: agent đã chạy xong job trước khi mất mạng, kết quả nằm trong hộp thư đi.
  const seeded = { t: 'result', jobId: id, status: 'ok', data: { marker: 'SEEDED' }, error: null, startedAt: 1, finishedAt: 2 };
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ done: { [id]: seeded }, order: [id], outbox: [id] }));
  const again = createAgent({ dir, log: silent, reconnectMinMs: 50, context: { networkInterfaces: () => FAKE_NICS } });
  agents.push(again);
  void agent; // agent gốc (chưa start) không dùng
  again.start();

  const job = await waitFinal(id);
  assert.equal(job.status, 'ok');
  assert.equal(job.result.marker, 'SEEDED'); // kết quả cũ, không phải kết quả chạy mới
  await waitFor(() => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).outbox.length === 0);
});

test('mã enroll chỉ dùng được một lần', async () => {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { name: 'MOT-LAN' } });
  const dir1 = mkdtemp('agent');
  await enroll({ masterUrl: base, token: body.token, name: 'A', dir: dir1 });
  await assert.rejects(enroll({ masterUrl: base, token: body.token, name: 'B', dir: mkdtemp('agent') }), /Enroll thất bại \(401\)/);
});

test('tên agent do Master đặt lúc tạo mã: bắt buộc, không trùng, agent không đổi được', async () => {
  // Thiếu tên: 400, không tạo mã.
  for (const b of [{}, { name: '   ' }, { name: '\u0001\u0002' }]) {
    const r = await api('/api/enroll-tokens', { method: 'POST', body: b });
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.equal(r.body.error, 'invalid_agent_name');
  }
  // Tên Master đặt thắng tên agent gửi lên; Master trả tên cho agent.
  const t1 = (await api('/api/enroll-tokens', { method: 'POST', body: { name: '  TEN-MASTER  ' } })).body;
  assert.equal(t1.name, 'TEN-MASTER');
  const cfg = await enroll({ masterUrl: base, token: t1.token, name: 'TEN-AGENT-TU-DAT', dir: mkdtemp('agent') });
  assert.equal(cfg.name, 'TEN-MASTER');
  const agents = (await api('/api/state')).body.agents;
  assert.equal(agents.find((a) => a.id === cfg.agentId).name, 'TEN-MASTER');
  assert.ok(!agents.some((a) => a.name === 'TEN-AGENT-TU-DAT'));

  // Trùng tên agent đang có (không phân biệt hoa thường): 409 lúc tạo mã.
  const dup = await api('/api/enroll-tokens', { method: 'POST', body: { name: 'ten-master' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'agent_name_taken');

  // Hai mã cùng tên: mã thứ hai bị từ chối lúc enroll (409) và KHÔNG bị dùng mất.
  const a2 = (await api('/api/enroll-tokens', { method: 'POST', body: { name: 'HAI-MA' } })).body;
  const b2 = (await api('/api/enroll-tokens', { method: 'POST', body: { name: 'HAI-MA' } })).body;
  const first = await enroll({ masterUrl: base, token: a2.token, dir: mkdtemp('agent') });
  await assert.rejects(enroll({ masterUrl: base, token: b2.token, dir: mkdtemp('agent') }), /Enroll thất bại \(409\): Đã có agent tên "HAI-MA"/);
  // Thu hồi agent cũ thì tên được dùng lại; mã thứ hai vẫn còn hiệu lực.
  assert.equal((await api(`/api/agents/${first.agentId}/revoke`, { method: 'POST', body: {} })).status, 200);
  const second = await enroll({ masterUrl: base, token: b2.token, dir: mkdtemp('agent') });
  assert.equal(second.name, 'HAI-MA');
});

test('API: cần admin token; từ chối loại tác vụ lạ và tham số sai', async () => {
  const noAuth = await api('/api/state', { auth: false });
  assert.equal(noAuth.status, 401);

  const { cfg } = await newAgent({ start: false, name: 'SRV-05' });
  const unknown = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'shell.exec', params: { cmd: 'calc' } } });
  assert.equal(unknown.status, 400);

  const badMac = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read', params: { expect: ['zz'] } } });
  assert.equal(badMac.status, 400);

  const badRegex = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read', params: { nameFilter: '(' } } });
  assert.equal(badRegex.status, 400);

  const noAgent = await api('/api/jobs', { method: 'POST', body: { agentId: '00000000-0000-0000-0000-000000000000', type: 'net.mac.read' } });
  assert.equal(noAgent.status, 404);
});

test('sai secret bị đóng kết nối (mã 4004) và không hiện online', async () => {
  const { cfg } = await newAgent({ start: false, name: 'SRV-06' });
  const code = await new Promise((resolve) => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/agent');
    ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', agentId: cfg.agentId, secret: 'sai-secret', capabilities: [] })));
    ws.on('close', (c) => resolve(c));
  });
  assert.equal(code, 4004);
  const a = (await api('/api/state')).body.agents.find((x) => x.id === cfg.agentId);
  assert.equal(a.online, false);
});

test('job hết hạn được đánh dấu expired', async () => {
  const { cfg } = await newAgent({ start: false, name: 'SRV-07' });
  const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read', ttlSec: 1 } });
  const job = await waitFinal(created.body.id);
  assert.equal(job.status, 'expired');
});

test('thu hồi agent: bị ngắt, không kết nối lại, không giao job mới', async () => {
  const { cfg } = await newAgent({ name: 'SRV-08' });
  await waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId)?.online);
  assert.equal((await api(`/api/agents/${cfg.agentId}/revoke`, { method: 'POST', body: {} })).status, 200);
  await waitFor(async () => !(await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId).online);
  await sleep(400); // agent thử lại vài lần nhưng bị từ chối
  assert.equal((await api('/api/state')).body.agents.find((a) => a.id === cfg.agentId).online, false);
  const job = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read' } });
  assert.equal(job.status, 409);
});

test('chữ ký job: sửa tham số hoặc sai khóa đều bị phát hiện', () => {
  const a = generateKeyPair();
  const b = generateKeyPair();
  const job = { id: 'j1', agentId: 'a1', type: 'net.mac.read', params: { expect: ['aa:bb:cc:dd:ee:ff'] }, expiresAt: 1 };
  const sig = signJob(job, a.privateKey);
  assert.equal(verifyJob(job, sig, a.publicKey), true);
  assert.equal(verifyJob({ ...job, params: { expect: ['11:22:33:44:55:66'] } }, sig, a.publicKey), false);
  assert.equal(verifyJob({ ...job, agentId: 'a2' }, sig, a.publicKey), false);
  assert.equal(verifyJob(job, sig, b.publicKey), false);
  assert.equal(verifyJob(job, 'khong-phai-chu-ky', a.publicKey), false);
});

test('normalizeMac chấp nhận các dạng thường gặp trong Sheet', () => {
  assert.equal(normalizeMac('AA-BB-CC-DD-EE-FF'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('aabb.ccdd.eeff'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('aabbccddeeff'), 'aa:bb:cc:dd:ee:ff');
  assert.equal(normalizeMac('aa:bb:cc'), null);
  assert.equal(normalizeMac(''), null);
});

test('agent báo kết quả tự tìm PlayWin: Master làm sạch, lưu, hiện ở agent; agent cũ thì null', async () => {
  const agentRow = async (id) => (await api('/api/state')).body.agents.find((a) => a.id === id);

  // Agent cũ (không có detectApps): playwin null.
  const old = await newAgent({ name: 'APPS-CU' });
  await waitFor(async () => (await agentRow(old.cfg.agentId))?.online);
  assert.equal((await agentRow(old.cfg.agentId)).playwin, null);

  // Agent mới: tìm ở nền sau welcome rồi gửi tin 'apps'. Dữ liệu bẩn bị làm sạch.
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { name: 'APPS-MOI' } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, dir });
  const found = {
    path: 'D:\\PlayWin\\PlayWin.exe\u0007' + 'x'.repeat(400),
    source: 'hacker',
    version: '1.6.2.0',
    others: Array.from({ length: 9 }, (_, i) => ({ path: `E:\\B${i}\\PlayWin.exe`, source: 'shortcut' })),
    secret: 'khong-duoc-luu',
  };
  const agent = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, detectApps: async () => ({ playwin: found, rac: 1 }) });
  agents.push(agent);
  agent.start();
  const a1 = await waitFor(async () => {
    const a = await agentRow(cfg.agentId);
    return a?.playwin ? a : null;
  });
  assert.equal(a1.playwin.path.length, 260);
  assert.ok(!a1.playwin.path.includes('\u0007'));
  assert.equal(a1.playwin.source, null, 'nguồn lạ bị bỏ');
  assert.equal(a1.playwin.version, '1.6.2.0');
  assert.equal(a1.playwin.others.length, 5, 'tối đa 5 bản khác');
  assert.equal(a1.playwin.others[0].source, 'shortcut');
  assert.ok(!JSON.stringify(a1.playwin).includes('khong-duoc-luu'), 'trường lạ không được lưu');

  agent.stop();
  await waitFor(async () => !(await agentRow(cfg.agentId)).online);

  // hello có sẵn trường apps (agent nối lại mang kết quả lần trước) cũng được lưu.
  const { secret } = JSON.parse(fs.readFileSync(path.join(dir, 'agent.json'), 'utf8'));
  const ws = new WebSocket(base.replace('http', 'ws') + '/agent');
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', v: 1, agentId: cfg.agentId, secret, version: '0.3.1', capabilities: ['app.playwin.login'], apps: { playwin: { path: 'C:\\PlayWin\\PlayWin.exe', source: 'registry', version: '1.6.2.0' } } }));
  const a2 = await waitFor(async () => ((await agentRow(cfg.agentId))?.playwin?.path === 'C:\\PlayWin\\PlayWin.exe' ? agentRow(cfg.agentId) : null));
  assert.equal(a2.playwin.source, 'registry');
  // Tin 'apps' sau đó: không thấy PlayWin.
  ws.send(JSON.stringify({ t: 'apps', apps: { playwin: { path: null, error: 'Không tìm thấy PlayWin (giả)' } } }));
  const a3 = await waitFor(async () => {
    const a = await agentRow(cfg.agentId);
    return a.playwin && !a.playwin.path ? a : null;
  });
  assert.equal(a3.playwin.error, 'Không tìm thấy PlayWin (giả)');
  assert.deepEqual(a3.playwin.others, []);
  // Tin chỉ có trình duyệt: gộp, không làm mất thông tin PlayWin; làm sạch trình duyệt.
  ws.send(JSON.stringify({ t: 'apps', apps: { browser: { channel: 'msedge', path: 'C:\\Edge\\msedge.exe', version: '159.0.4402.78', source: 'auto', others: [{ channel: 'chrome', version: '1' }, { channel: 'firefox' }] } } }));
  const a4 = await waitFor(async () => {
    const a = await agentRow(cfg.agentId);
    return a.browser ? a : null;
  });
  assert.equal(a4.browser.channel, 'msedge');
  assert.deepEqual(a4.browser.others.map((o) => o.channel), ['chrome'], 'channel lạ bị bỏ');
  assert.equal(a4.playwin.error, 'Không tìm thấy PlayWin (giả)', 'thông tin PlayWin vẫn còn');
  ws.send(JSON.stringify({ t: 'apps', apps: { browser: { channel: 'firefox', error: 'Máy chưa cài (giả)' } } }));
  const a5 = await waitFor(async () => {
    const a = await agentRow(cfg.agentId);
    return a.browser && !a.browser.channel ? a : null;
  });
  assert.equal(a5.browser.error, 'Máy chưa cài (giả)');

  // Dữ liệu sai dạng không ghi đè.
  ws.send(JSON.stringify({ t: 'apps', apps: 'rac' }));
  ws.send(JSON.stringify({ t: 'apps', apps: { playwin: [1, 2] } }));
  await sleep(150);
  assert.equal((await agentRow(cfg.agentId)).playwin.error, 'Không tìm thấy PlayWin (giả)');
  ws.close();
});
