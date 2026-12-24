// Agent tự kiểm sức khỏe máy, kiểm trước khi chạy job, lệch giờ, file trạng thái hỏng, báo lý do sập; Master lưu, ghi nhật ký.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { generateKeyPair, signJob } from '@opshub/shared';
import { createMaster, cleanHealth } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { checkHealth, preflight, healthKey, LIMITS } from '../apps/agent/src/health.js';
import { openState } from '../apps/agent/src/state.js';
import { describeError, lastCrash, markCrashSent, pendingCrash, writeCrash, EXIT_CRASH } from '../apps/agent/src/crash.js';
import { formatStatus } from '../apps/agent/src/status.js';
import { netMacRead } from '../apps/agent/src/tasks/net-mac-read.js';

const ADMIN = 'test-admin-token';
const silent = () => {};
const MB = 1024 * 1024;
const GB = 1024 * MB;
const FAKE_NICS = { Ethernet: [{ address: '10.0.0.5', family: 'IPv4', mac: 'AA:BB:CC:00:00:01', internal: false }] };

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

/** Máy giả: mặc định mọi thứ ổn; o đổi từng phép đo. Đối tượng sửa được giữa chừng (o.set). */
function fakeProbe(o = {}) {
  const v = { release: '10.0.20348', mem: 8 * GB, disk: 50 * GB, writeErr: null, session: { name: 'Console', id: 1, locked: false }, ...o };
  return {
    platform: 'win32',
    release: () => v.release,
    freeMem: () => v.mem,
    freeDisk: () => v.disk,
    tryWrite: () => v.writeErr,
    session: async () => v.session,
    set: (x) => Object.assign(v, x),
  };
}
const lv = (h) => Object.fromEntries(h.checks.map((c) => [c.id, c.level]));

// ---------------- Kiểm từng mục (máy giả) ----------------

test('tự kiểm: máy ổn thì mọi mục ok; thiếu dữ liệu thì bỏ mục', async () => {
  const h = await checkHealth({ dirs: ['X'], clockOffsetMs: 500, probe: fakeProbe() });
  assert.deepEqual(lv(h), { clock: 'ok', disk: 'ok', write: 'ok', state: 'ok', session: 'ok', memory: 'ok', os: 'ok', crash: 'ok' });
  assert.ok(h.checks.every((c) => typeof c.msg === 'string'));
  // Chưa nối Master (chưa biết lệch giờ), không phải Windows: không có mục đồng hồ, phiên.
  const h2 = await checkHealth({ dirs: ['X'], probe: { ...fakeProbe(), platform: 'linux' } });
  assert.equal(lv(h2).clock, undefined);
  assert.equal(lv(h2).session, undefined);
});

test('tự kiểm: ngưỡng đồng hồ, ổ đĩa, RAM, phiên Windows, phiên bản Windows, quyền ghi', async () => {
  const run = (probe, extra = {}) => checkHealth({ dirs: ['X'], probe, ...extra }).then(lv);
  assert.equal((await run(fakeProbe(), { clockOffsetMs: 2 * 60_000 })).clock, 'warn');
  assert.equal((await run(fakeProbe(), { clockOffsetMs: -2 * 3600_000 })).clock, 'error');
  assert.equal((await run(fakeProbe({ disk: 1 * GB }))).disk, 'warn');
  assert.equal((await run(fakeProbe({ disk: 100 * MB }))).disk, 'error');
  assert.equal((await run(fakeProbe({ mem: 400 * MB }))).memory, 'warn');
  assert.equal((await run(fakeProbe({ mem: 100 * MB }))).memory, 'error');
  assert.equal((await run(fakeProbe({ session: { name: 'Console', id: 1, locked: true } }))).session, 'warn');
  assert.equal((await run(fakeProbe({ session: { name: 'Services', id: 0, locked: false } }))).session, 'error');
  assert.equal((await run(fakeProbe({ release: '6.3.9600' }))).os, 'warn');
  assert.equal((await run(fakeProbe({ writeErr: 'EPERM' }))).write, 'error');

  const clock = (await checkHealth({ dirs: ['X'], clockOffsetMs: -2 * 3600_000, probe: fakeProbe() })).checks.find((c) => c.id === 'clock');
  assert.match(clock.value, /nhanh 2\.0 giờ/);
  assert.match(clock.msg, /chỉnh giờ/);
});

test('tự kiểm: file trạng thái hỏng, lỗi ghi, lần sập gần đây, ứng dụng thiếu (chỉ khi agent có việc đó)', async () => {
  const now = Date.now();
  const p = fakeProbe();
  const base = { dirs: ['X'], probe: p, now };
  assert.equal(lv(await checkHealth({ ...base, stateHealth: { corrupt: { at: now - 1000, file: 'state.corrupt-x.json', error: 'Unexpected token' } } })).state, 'error');
  assert.equal(lv(await checkHealth({ ...base, stateHealth: { corrupt: { at: now - 2 * LIMITS.recentMs, file: 'x', error: 'x' } } })).state, 'ok', 'quá 24 giờ thì thôi báo');
  assert.equal(lv(await checkHealth({ ...base, stateHealth: { saveError: { at: now, error: 'ENOSPC' } } })).write, 'error');
  const crashed = await checkHealth({ ...base, crash: { at: now - 60_000, version: '0.4.0', message: 'boom' } });
  assert.equal(lv(crashed).crash, 'warn');
  assert.match(crashed.checks.find((c) => c.id === 'crash').msg, /boom/);
  assert.equal(lv(await checkHealth({ ...base, crash: { at: now - 2 * LIMITS.recentMs, message: 'cũ' } })).crash, 'ok');

  const apps = { playwin: { path: null, error: 'Không tìm thấy PlayWin (giả)' }, browser: { channel: 'msedge', version: '159' } };
  const noCap = lv(await checkHealth({ ...base, apps, capabilities: ['net.mac.read'] }));
  assert.equal(noCap.playwin, undefined, 'agent không có việc PlayWin thì không báo');
  const withCap = await checkHealth({ ...base, apps, capabilities: ['app.playwin.login', 'web.viva88.credit'] });
  assert.equal(lv(withCap).playwin, 'warn');
  assert.equal(lv(withCap).browser, 'ok');
  assert.equal(withCap.checks.find((c) => c.id === 'playwin').msg, 'Không tìm thấy PlayWin (giả)');
});

test('tự kiểm trên máy thật: chạy được, có các mục cơ bản, trong 15 giây', async () => {
  const dir = mkdtemp('health-real');
  const t0 = Date.now();
  const h = await checkHealth({ dirs: [dir], clockOffsetMs: 0 });
  assert.ok(Date.now() - t0 < 15_000);
  for (const id of ['clock', 'disk', 'write', 'memory', 'os']) assert.ok(h.checks.some((c) => c.id === id), id);
  assert.equal(lv(h).write, 'ok');
  if (process.platform === 'win32') assert.ok(h.checks.some((c) => c.id === 'session'), 'Windows: có mục phiên');
  assert.deepEqual(fs.readdirSync(dir), [], 'file ghi thử đã xóa');
});

test('kiểm trước job: ổ đầy / không ghi được thì chặn; phiên dịch vụ chặn việc cần màn hình; màn hình khóa không chặn', async () => {
  assert.deepEqual(await preflight({ dir: 'X', probe: fakeProbe() }), []);
  assert.deepEqual((await preflight({ dir: 'X', probe: fakeProbe({ disk: 100 * MB }) })).map((c) => c.id), ['disk']);
  assert.deepEqual((await preflight({ dir: 'X', probe: fakeProbe({ writeErr: 'EACCES' }) })).map((c) => c.id), ['write']);
  const svc = fakeProbe({ session: { name: 'Services', id: 0 } });
  assert.deepEqual(await preflight({ dir: 'X', probe: svc }), [], 'việc không cần màn hình vẫn chạy');
  assert.deepEqual((await preflight({ dir: 'X', needsDesktop: true, probe: svc })).map((c) => c.id), ['session']);
  assert.deepEqual(await preflight({ dir: 'X', needsDesktop: true, probe: fakeProbe({ session: { name: 'Console', id: 1, locked: true } }) }), []);
  assert.deepEqual(await preflight({ dir: 'X', probe: fakeProbe({ disk: 1 * GB }) }), [], 'mới cảnh báo thì chưa chặn');
});

test('chỉ gửi khi kết quả đổi: khóa so mục + mức, không so giá trị', async () => {
  const a = await checkHealth({ dirs: ['X'], probe: fakeProbe({ disk: 40 * GB }) });
  const b = await checkHealth({ dirs: ['X'], probe: fakeProbe({ disk: 41 * GB }) });
  const c = await checkHealth({ dirs: ['X'], probe: fakeProbe({ disk: 1 * GB }) });
  assert.equal(healthKey(a), healthKey(b));
  assert.notEqual(healthKey(a), healthKey(c));
});

test('dòng trạng thái cửa sổ agent nhắc lỗi máy', () => {
  const s = { name: 'MAY-1', version: '0.4.0', conn: 'connected', running: [], queued: 0, update: null, lastJob: null };
  assert.match(formatStatus({ ...s, health: { errors: 2, warns: 1 } }), /⚠ Máy có 2 lỗi/);
  assert.match(formatStatus({ ...s, health: { errors: 0, warns: 3 } }), /⚠ 3 cảnh báo/);
  assert.doesNotMatch(formatStatus({ ...s, health: null }), /⚠/);
});

// ---------------- File trạng thái, lý do sập ----------------

test('state.json hỏng: giữ lại thành state.corrupt-*.json, bắt đầu trống, báo lỗi; ghi lỗi không làm sập agent', () => {
  const dir = mkdtemp('state');
  fs.writeFileSync(path.join(dir, 'state.json'), '{"done": {"a": 1}, "order": [');
  const logs = [];
  const st = openState(dir, { log: (m) => logs.push(m) });
  assert.ok(st.health().corrupt, 'có cờ hỏng');
  assert.match(st.health().corrupt.file, /^state\.corrupt-.*\.json$/);
  assert.ok(fs.existsSync(path.join(dir, st.health().corrupt.file)), 'file hỏng được giữ');
  assert.ok(!fs.existsSync(path.join(dir, 'state.json')));
  assert.deepEqual(st.pending(), []);
  assert.match(logs.join('\n'), /bị hỏng/);

  // Sai cấu trúc (JSON hợp lệ nhưng không phải trạng thái) cũng coi là hỏng.
  const dir2 = mkdtemp('state');
  fs.writeFileSync(path.join(dir2, 'state.json'), '[1,2,3]');
  assert.ok(openState(dir2).health().corrupt);
  // File tốt: không cờ.
  const dir3 = mkdtemp('state');
  openState(dir3).putResult('j1', { t: 'result', jobId: 'j1' });
  const ok = openState(dir3);
  assert.equal(ok.health().corrupt, null);
  assert.equal(ok.getDone('j1').jobId, 'j1');

  // Ghi lỗi (giả bằng một thư mục trùng tên file tạm): không ném lỗi, báo saveError; ghi lại được thì hết.
  const dir4 = mkdtemp('state');
  fs.mkdirSync(path.join(dir4, 'state.json.tmp'));
  const st4 = openState(dir4);
  assert.doesNotThrow(() => st4.putResult('j1', { t: 'result', jobId: 'j1' }));
  assert.ok(st4.health().saveError);
  assert.equal(st4.pending().length, 1, 'kết quả vẫn trong bộ nhớ để gửi Master');
  fs.rmdirSync(path.join(dir4, 'state.json.tmp'));
  st4.ack('j1');
  assert.equal(st4.health().saveError, null);
});

test('lý do sập: ghi, đọc, đánh dấu đã gửi, lấy lần gần nhất', () => {
  const dir = mkdtemp('crash');
  assert.equal(lastCrash(dir), null);
  const d = describeError(new Error('hỏng rồi'));
  assert.equal(d.message, 'hỏng rồi');
  assert.match(d.where ?? '', /health\.test\.js/);
  assert.equal(describeError('chuỗi').message, 'chuỗi');
  assert.ok(writeCrash(dir, { version: '0.4.0', ...d }));
  assert.equal(pendingCrash(dir).message, 'hỏng rồi');
  markCrashSent(dir);
  assert.equal(pendingCrash(dir), null);
  assert.equal(lastCrash(dir).message, 'hỏng rồi', 'đã gửi vẫn tính là sập gần đây');
  assert.equal(EXIT_CRASH, 4);
});

test('agent sập vì lỗi không bắt: ghi last-crash.json và thoát mã 4 (bộ giám sát chạy lại), không phải mã 1', async () => {
  const dir = mkdtemp('crash-run');
  // Danh tính giả trỏ tới cổng không có Master: agent vẫn chạy, nối thất bại, rồi sập theo lệnh thử.
  fs.writeFileSync(
    path.join(dir, 'agent.json'),
    JSON.stringify({ agentId: '00000000-0000-4000-8000-000000000000', secret: 'x', masterUrl: 'http://127.0.0.1:9', masterPublicKey: 'x', name: 'SAP' }),
  );
  const run = () =>
    new Promise((resolve) => {
      const p = spawn(process.execPath, [path.resolve('apps/agent/src/index.js'), 'run', '--dir', dir], {
        env: { ...process.env, NODE_ENV: 'test', OPSHUB_TEST_CRASH_AFTER_MS: '300' },
      });
      let out = '';
      p.stdout.on('data', (x) => (out += x));
      p.stderr.on('data', (x) => (out += x));
      const timer = setTimeout(() => p.kill(), 3000);
      p.on('exit', (code) => {
        clearTimeout(timer);
        resolve({ code, out });
      });
    });
  const r = await run();
  assert.equal(r.code, 4, r.out);
  const c = pendingCrash(dir);
  assert.match(c.message, /Thử sập/);
  assert.equal(c.kind, 'uncaughtException');
  assert.ok(c.version);
  assert.ok(!fs.existsSync(path.join(dir, 'agent.lock')), 'khóa được nhả để lần chạy lại lấy được');
  // Đã có lần sập ghi lại: lệnh thử không sập nữa (agent chạy bình thường tới khi bị tắt).
  const r2 = await run();
  assert.notEqual(r2.code, 4);
});

// ---------------- Với Master ----------------

let master;
let base;
const agents = [];
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const agentRow = async (id) => (await api('/api/state')).body.agents.find((a) => a.id === id);
const auditOf = async (id, action) => (await api('/api/audit?limit=300')).body.filter((r) => r.actor === `agent:${id}` && r.action === action);
const waitFinal = (id) =>
  waitFor(async () => {
    const j = (await api(`/api/jobs/${id}`)).body;
    return ['ok', 'fail', 'needs_human', 'expired'].includes(j.status) ? j : null;
  });

async function newAgent(name, opts = {}) {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { name } });
  const dir = opts.dir ?? mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, dir });
  if (opts.beforeStart) opts.beforeStart(dir);
  const agent = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, context: { networkInterfaces: () => FAKE_NICS }, ...opts.agent });
  agents.push(agent);
  agent.start();
  await waitFor(async () => (await agentRow(cfg.agentId))?.online);
  return { agent, dir, cfg };
}

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir: mkdtemp('master'), adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, offlineAlertMs: 600, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});
after(async () => {
  for (const a of agents) a.stop();
  await master.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('Master nhận kết quả tự kiểm: lưu, hiện ở agent; nhật ký chỉ ghi khi chuyển sang có lỗi / hết lỗi', async () => {
  const probe = fakeProbe({ disk: 100 * MB });
  const { cfg } = await newAgent('SK-1', { agent: { healthProbe: probe, healthIntervalMs: 100 } });
  const a1 = await waitFor(async () => {
    const a = await agentRow(cfg.agentId);
    return a.health?.checks.some((c) => c.id === 'disk' && c.level === 'error') ? a : null;
  });
  assert.ok(Number.isFinite(a1.health.at));
  assert.ok(a1.health.checks.find((c) => c.id === 'disk').msg.length > 10);
  await sleep(400); // vài lần kiểm định kỳ, kết quả không đổi
  assert.equal((await auditOf(cfg.agentId, 'agent.health_error')).length, 1, 'không ghi lặp');
  const { detail } = (await auditOf(cfg.agentId, 'agent.health_error'))[0];
  assert.deepEqual(detail.errors.map((e) => e.id), ['disk']);

  probe.set({ disk: 50 * GB });
  await waitFor(async () => (await agentRow(cfg.agentId)).health.checks.find((c) => c.id === 'disk').level === 'ok');
  await waitFor(async () => (await auditOf(cfg.agentId, 'agent.health_ok')).length === 1);
});

test('Master làm sạch kết quả tự kiểm: bỏ mục/mức lạ, cắt chữ dài, trùng mục; sai dạng thì bỏ qua; agent cũ thì null', async () => {
  assert.equal(cleanHealth('rac'), null);
  assert.equal(cleanHealth({ checks: 'x' }), null);
  const h = cleanHealth({
    at: 5,
    checks: [
      { id: 'disk', level: 'error', value: '1 MB\u0007', msg: 'x'.repeat(500), secret: 'khong-luu' },
      { id: 'disk', level: 'ok' },
      { id: 'hacker', level: 'error' },
      { id: 'clock', level: 'boom' },
      ...Array.from({ length: 30 }, () => ({ id: 'os', level: 'ok' })),
    ],
  });
  assert.equal(h.checks.length, 2);
  assert.equal(h.checks[0].value, '1 MB');
  assert.equal(h.checks[0].msg.length, 300);
  assert.ok(!JSON.stringify(h).includes('khong-luu'));

  const { cfg } = await newAgent('SK-CU', { agent: { health: false } });
  assert.equal((await agentRow(cfg.agentId)).health, null, 'agent không gửi tự kiểm thì null');
  assert.equal((await agentRow(cfg.agentId)).lastCrash, null);
});

test('kiểm trước job: ổ đầy thì job trả cần người kèm lý do, không chạy; việc cần màn hình ở phiên dịch vụ cũng vậy', async () => {
  const probe = fakeProbe({ disk: 100 * MB });
  let ran = 0;
  const tasks = { 'net.mac.read': { ...netMacRead, needsDesktop: true, run: (p, ctx) => (ran++, netMacRead.run(p, ctx)) } };
  const { cfg } = await newAgent('SK-PF', { agent: { healthProbe: probe, tasks } });
  const job = async () => waitFinal((await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read' } })).body.id);

  const j1 = await job();
  assert.equal(j1.status, 'needs_human');
  assert.match(j1.error, /Ổ đĩa sắp đầy/);
  assert.deepEqual(j1.result.preflight.map((c) => c.id), ['disk']);
  assert.equal(ran, 0, 'không chạy việc');

  probe.set({ disk: 50 * GB, session: { name: 'Services', id: 0 } });
  const j2 = await job();
  assert.equal(j2.status, 'needs_human');
  assert.deepEqual(j2.result.preflight.map((c) => c.id), ['session']);

  probe.set({ session: { name: 'Console', id: 1, locked: true } });
  const j3 = await job();
  assert.equal(j3.status, 'ok', 'màn hình khóa không chặn');
  assert.equal(ran, 1);
});

test('lệch giờ: máy chạy sai giờ 2 tiếng (nhanh hoặc chậm) vẫn nhận đúng job còn hạn và báo lỗi đồng hồ', async () => {
  for (const skew of [2 * 3600_000, -2 * 3600_000]) {
    const { agent, cfg } = await newAgent(`SK-GIO${skew > 0 ? '+' : '-'}`, { agent: { now: () => Date.now() + skew, healthProbe: fakeProbe() } });
    assert.ok(Math.abs(agent.clockOffsetMs + skew) < 5000, `độ lệch đo được ${agent.clockOffsetMs}`);
    const created = await api('/api/jobs', { method: 'POST', body: { agentId: cfg.agentId, type: 'net.mac.read', ttlSec: 60 } });
    assert.equal((await waitFinal(created.body.id)).status, 'ok');
    const a = await waitFor(async () => {
      const x = await agentRow(cfg.agentId);
      return x.health?.checks.find((c) => c.id === 'clock') ? x : null;
    });
    assert.equal(a.health.checks.find((c) => c.id === 'clock').level, 'error');
  }
});

test('lệch giờ phía agent: hạn job so theo giờ Master; job hết hạn thật bị từ chối kèm độ lệch', async () => {
  // Master giả (khóa ký riêng) để gửi job có hạn tùy ý.
  const keys = generateKeyPair();
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.on('listening', r));
  const results = [];
  let sock;
  wss.on('connection', (ws) => {
    sock = ws;
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'hello') ws.send(JSON.stringify({ t: 'welcome', v: 1, serverTime: Date.now(), heartbeatMs: 30_000 }));
      if (m.t === 'result') results.push(m);
    });
  });
  const dir = mkdtemp('agent-gio');
  const agentId = '11111111-1111-4111-8111-111111111111';
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify({ agentId, secret: 's', masterUrl: `http://127.0.0.1:${wss.address().port}`, masterPublicKey: keys.publicKey, name: 'GIO' }));
  // Giờ máy chạy nhanh 2 tiếng.
  const agent = createAgent({ dir, log: silent, health: false, now: () => Date.now() + 2 * 3600_000, context: { networkInterfaces: () => FAKE_NICS } });
  agents.push(agent);
  agent.start();
  await waitFor(() => agent.connected);
  const send = (id, expiresAt) => {
    const job = { id, agentId, type: 'net.mac.read', params: {}, createdAt: Date.now(), expiresAt };
    sock.send(JSON.stringify({ t: 'job', job, sig: signJob(job, keys.privateKey) }));
  };
  send('job-con-han', Date.now() + 30_000);
  send('job-het-han', Date.now() - 5 * 60_000);
  await waitFor(() => results.length === 2);
  const r = Object.fromEntries(results.map((x) => [x.jobId, x]));
  assert.equal(r['job-con-han'].status, 'ok', 'máy nhanh 2 tiếng vẫn chạy job còn hạn theo giờ Master');
  assert.equal(r['job-het-han'].status, 'fail');
  assert.match(r['job-het-han'].error, /^expired \(giờ máy lệch Master ~-7\d{3} giây\)$/);
  agent.stop();
  await new Promise((res) => wss.close(res));
});

test('agent báo lần sập trước khi nối lại: Master lưu, ghi nhật ký một lần; file đổi thành đã gửi', async () => {
  const at = Date.now() - 5000;
  const { cfg, dir } = await newAgent('SK-SAP', {
    agent: { healthProbe: fakeProbe() },
    beforeStart: (d) => writeCrash(d, { version: '0.4.0', kind: 'uncaughtException', message: 'Thử sập (giả)', where: 'at x (agent.js:1:1)' }),
  });
  const a = await waitFor(async () => {
    const x = await agentRow(cfg.agentId);
    return x.lastCrash ? x : null;
  });
  assert.equal(a.lastCrash.message, 'Thử sập (giả)');
  assert.equal(a.lastCrash.kind, 'uncaughtException');
  assert.ok(a.lastCrash.at >= at);
  await waitFor(async () => (await auditOf(cfg.agentId, 'agent.crash')).length === 1);
  assert.equal(pendingCrash(dir), null, 'đã gửi thì không gửi lại');
  assert.ok(fs.existsSync(path.join(dir, 'last-crash.sent.json')));
  // Mục kiểm "sập gần đây" là cảnh báo.
  await waitFor(async () => (await agentRow(cfg.agentId)).health?.checks.find((c) => c.id === 'crash')?.level === 'warn');

  // Gửi lại cùng một lần sập (giả agent không kịp đổi tên file): Master không ghi trùng.
  const { secret } = JSON.parse(fs.readFileSync(path.join(dir, 'agent.json'), 'utf8'));
  const sent = JSON.parse(fs.readFileSync(path.join(dir, 'last-crash.sent.json'), 'utf8'));
  const ws = new WebSocket(base.replace('http', 'ws') + '/agent');
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'hello', v: 1, agentId: cfg.agentId, secret, version: '0.4.0', capabilities: [] }));
  await sleep(100);
  ws.send(JSON.stringify({ t: 'crash', crash: sent }));
  ws.send(JSON.stringify({ t: 'crash', crash: { at: 'rac' } }));
  await sleep(200);
  assert.equal((await auditOf(cfg.agentId, 'agent.crash')).length, 1);
  ws.close();
});

test('agent mất kết nối lâu: nhật ký ghi một lần; nối lại rồi mất lần nữa thì ghi lại', async () => {
  const { agent, cfg, dir } = await newAgent('SK-OFF', { agent: { health: false } });
  agent.stop();
  await waitFor(async () => (await auditOf(cfg.agentId, 'agent.offline_long')).length === 1, 5000);
  await sleep(400);
  assert.equal((await auditOf(cfg.agentId, 'agent.offline_long')).length, 1, 'không ghi lặp');

  const again = createAgent({ dir, log: silent, reconnectMinMs: 50, reconnectMaxMs: 200, health: false });
  agents.push(again);
  again.start();
  await waitFor(async () => (await agentRow(cfg.agentId))?.online);
  again.stop();
  await waitFor(async () => (await auditOf(cfg.agentId, 'agent.offline_long')).length === 2, 5000);
});
