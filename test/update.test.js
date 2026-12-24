// Test tự cập nhật agent: chữ ký bản phát hành, API Master (tải lên, chỉ định, cho agent tải), bộ cập nhật của agent,
// bộ giám sát (launcher.mjs) với tiến trình con giả, và đầu-cuối: gói thật 3.0.0 tự lên 3.0.1.
// Chỉ dùng dữ liệu giả, Master chạy trong tiến trình test; không mở app hay trang web thật.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { createUpdater } from '../apps/agent/src/updater.js';
import { packAgent, PACK_NAME } from '../scripts/pack-agent.js';
import { compareVersions, generateKeyPair, isVersion, RELEASE_KIND, signJob, signRelease, verifyJob, verifyRelease } from '@opshub/shared';

const ADMIN = 'test-admin-token';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAUNCHER = path.resolve('apps/agent/launcher/launcher.mjs');
const TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-${p}-`));
  tmp.push(d);
  return d;
};
async function waitFor(fn, ms = 8000) {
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
const agents = [];
const children = [];
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const upload = async (buf) => {
  const res = await fetch(base + '/api/releases', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${ADMIN}` },
    body: buf,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const agentState = async (id) => (await api('/api/state')).body.agents.find((a) => a.id === id);

/** Thư mục versions/<v> giả (agent/src/index.js + version.js + package.json), nén zip, ghép dòng mô tả thành file .update. */
function fakeUpdate(version, { codeVersion = version, note } = {}) {
  const d = mkdtemp('rel');
  fs.mkdirSync(path.join(d, 'agent/src'), { recursive: true });
  fs.writeFileSync(path.join(d, 'agent/src/index.js'), '// agent giả\n');
  fs.writeFileSync(path.join(d, 'agent/src/version.js'), `export const AGENT_VERSION = '${codeVersion}';\n`);
  fs.writeFileSync(path.join(d, 'agent/package.json'), '{"type":"module"}\n');
  const zip = path.join(mkdtemp('zip'), 'u.zip');
  assert.equal(spawnSync(TAR, ['-a', '-c', '-f', zip, '-C', d, 'agent']).status, 0);
  const header = JSON.stringify({ format: 'opshub-agent-update', version, protocol: 1, createdAt: Date.now(), ...(note !== undefined ? { note } : {}) });
  return Buffer.concat([Buffer.from(header + '\n'), fs.readFileSync(zip)]);
}

/** Agent thật trong tiến trình test, có bộ cập nhật (installDir giả); exit ghi lại thay vì thoát tiến trình. */
async function newAgent(name, { version, tasks, installDir = mkdtemp('install'), updater = true } = {}) {
  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { label: name } });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: base, token: body.token, name, dir });
  const exits = [];
  const start = (v) => {
    const agent = createAgent({
      dir,
      version: v,
      log: silent,
      reconnectMinMs: 50,
      reconnectMaxMs: 200,
      tasks,
      createUpdater:
        updater === true
          ? (a) => createUpdater({ ...a, installDir, exit: (nv) => exits.push(nv) })
          : updater || undefined,
    });
    agents.push(agent);
    agent.start();
    return agent;
  };
  const agent = start(version);
  await waitFor(async () => (await agentState(cfg.agentId))?.online);
  return { id: cfg.agentId, agent, dir, installDir, exits, start };
}

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir: mkdtemp('master'), adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});

after(async () => {
  for (const a of agents) a.stop();
  for (const c of children) if (c.exitCode === null) c.kill();
  await master.stop();
  await sleep(200);
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

// ---------------- Gói dùng chung ----------------

test('chữ ký bản phát hành: đúng thì qua; sửa nội dung, sai khóa, lẫn với chữ ký job đều bị từ chối', () => {
  const k = generateKeyPair();
  const other = generateKeyPair();
  const m = { kind: RELEASE_KIND, version: '1.2.3', sha256: 'a'.repeat(64), size: 10, protocol: 1, createdAt: 1, publishedAt: 2 };
  const sig = signRelease(m, k.privateKey);
  assert.equal(verifyRelease(m, sig, k.publicKey), true);
  assert.equal(verifyRelease({ ...m, sha256: 'b'.repeat(64) }, sig, k.publicKey), false);
  assert.equal(verifyRelease({ ...m, version: '9.9.9' }, sig, k.publicKey), false);
  assert.equal(verifyRelease(m, sig, other.publicKey), false);
  assert.equal(verifyRelease(m, 'rác', k.publicKey), false);
  // Tách miền: chữ ký job không dùng làm chữ ký bản phát hành được và ngược lại.
  assert.equal(verifyRelease(m, signJob(m, k.privateKey), k.publicKey), false);
  assert.equal(verifyJob(m, sig, k.publicKey), false);
  assert.throws(() => signRelease({ ...m, kind: 'job' }, k.privateKey), /kind/);
  assert.equal(verifyRelease({ ...m, kind: undefined }, sig, k.publicKey), false);
});

test('so sánh phiên bản x.y.z', () => {
  assert.ok(compareVersions('0.2.0', '0.10.0') < 0, 'so theo số, không theo chữ');
  assert.ok(compareVersions('1.0.0', '0.99.99') > 0);
  assert.equal(compareVersions('2.3.4', '2.3.4'), 0);
  for (const bad of ['1.2', '1.2.3.4', 'v1.2.3', '01.2.3', '1.2.x', '', null]) assert.equal(isVersion(bad), false, String(bad));
  assert.throws(() => compareVersions('1.2', '1.2.3'));
});

// ---------------- Master ----------------

test('tải bản phát hành lên: sai định dạng bị từ chối; đúng thì Master tính sha256 và ký; phải lớn hơn bản đã có', async () => {
  assert.equal((await upload(Buffer.from('khong phai file cap nhat'))).status, 400);
  assert.equal((await upload(Buffer.from('{"format":"khac","version":"1.0.0"}\nPK\x03\x04' + 'x'.repeat(30)))).status, 400);
  assert.equal((await upload(Buffer.from('{"format":"opshub-agent-update","version":"1.0"}\nPK\x03\x04' + 'x'.repeat(30)))).status, 400);
  assert.equal((await upload(Buffer.from('{"format":"opshub-agent-update","version":"1.0.0"}\nkhong-phai-zip' + 'x'.repeat(30)))).status, 400);

  const buf = fakeUpdate('1.0.0');
  const r = await upload(buf);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const zip = buf.subarray(buf.indexOf(10) + 1);
  assert.equal(r.body.sha256, crypto.createHash('sha256').update(zip).digest('hex'));
  assert.equal(r.body.size, zip.length);
  const row = master.db.prepare('SELECT * FROM releases WHERE version = ?').get('1.0.0');
  const pub = (await api('/api/state')).body;
  assert.ok(Array.isArray(pub.releases) && pub.releases.some((x) => x.version === '1.0.0'));
  // Chữ ký kiểm được bằng khóa công khai mà agent nhận lúc enroll.
  const { id, dir } = await newAgent('UPD-KY', { version: '0.9.0', updater: null });
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'agent.json'), 'utf8'));
  assert.equal(verifyRelease(JSON.parse(row.manifest), row.sig, cfg.masterPublicKey), true);
  assert.ok(id);

  assert.equal((await upload(fakeUpdate('1.0.0'))).status, 409, 'trùng phiên bản');
  assert.equal((await upload(fakeUpdate('0.5.0'))).status, 409, 'nhỏ hơn bản đã có');
  const noAuth = await fetch(base + '/api/releases', { method: 'POST', body: fakeUpdate('1.0.1') });
  assert.equal(noAuth.status, 401);
});

test('chỉ định cập nhật: chỉ agent được chọn; bỏ qua agent đã mới hơn và agent không tự cập nhật được; tải bản cần đúng secret và đúng bản đích', async () => {
  assert.equal((await upload(fakeUpdate('1.1.0'))).status, 201);
  const a = await newAgent('UPD-A', { version: '1.0.0', updater: () => ({ enabled: true, handle: () => {}, cancel: () => {} }) });
  const b = await newAgent('UPD-B', { version: '1.0.0', updater: () => ({ enabled: true, handle: () => {}, cancel: () => {} }) });
  const newer = await newAgent('UPD-MOI', { version: '2.0.0', updater: null });
  const plain = await newAgent('UPD-THUONG', { version: '1.0.0', updater: null });

  const r = await api('/api/releases/1.1.0/rollout', { method: 'POST', body: { agentIds: [a.id, newer.id, plain.id] } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.targeted, [a.id]);
  assert.deepEqual(r.body.skipped.map((x) => x.reason).sort(), ['already_newer', 'not_supported']);
  assert.equal((await agentState(a.id)).targetVersion, '1.1.0');
  assert.equal((await agentState(a.id)).updateState, 'pending');
  assert.equal((await agentState(b.id)).targetVersion, null, 'agent không được chọn thì không đổi');
  assert.equal((await api('/api/releases/9.9.9/rollout', { method: 'POST', body: { all: true } })).status, 404);
  assert.equal((await api('/api/releases/1.1.0/rollout', { method: 'POST', body: { agentIds: [] } })).status, 400);

  const cfgA = JSON.parse(fs.readFileSync(path.join(a.dir, 'agent.json'), 'utf8'));
  const cfgB = JSON.parse(fs.readFileSync(path.join(b.dir, 'agent.json'), 'utf8'));
  const dl = (cfg, v = '1.1.0', secret = cfg.secret) =>
    fetch(`${base}/api/agent/releases/${v}`, { headers: { 'x-agent-id': cfg.agentId, 'x-agent-secret': secret } });
  assert.equal((await dl(cfgA, '1.1.0', 'sai-secret')).status, 401);
  assert.equal((await fetch(`${base}/api/agent/releases/1.1.0`)).status, 401);
  assert.equal((await dl(cfgB)).status, 403, 'không phải bản đích của B');
  assert.equal((await dl(cfgA, '1.0.0')).status, 403, 'không phải bản đích của A');
  const ok = await dl(cfgA);
  assert.equal(ok.status, 200);
  const got = Buffer.from(await ok.arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(got).digest('hex'), (await api('/api/releases')).body.find((x) => x.version === '1.1.0').sha256);

  assert.equal((await api('/api/releases/1.1.0', { method: 'DELETE' })).status, 409, 'đang là bản đích thì không xóa được');
  const c = await api(`/api/agents/${a.id}/update/cancel`, { method: 'POST' });
  assert.equal(c.status, 200);
  assert.equal(c.body.targetVersion, null);
  assert.equal((await api(`/api/agents/${a.id}/update/cancel`, { method: 'POST' })).status, 409, 'không còn lệnh để hủy');
  assert.equal((await dl(cfgA)).status, 403, 'hủy rồi thì không tải được nữa');
});

test('agent đang cập nhật bị coi là bận: giao đợt việc trả 409 agent_updating; báo lỗi thì về rảnh; Thử lại gửi lại lệnh', async () => {
  assert.equal((await upload(fakeUpdate('1.2.0'))).status, 201);
  const got = [];
  let send;
  const a = await newAgent('UPD-BAN', {
    version: '1.0.0',
    updater: (x) => {
      send = x.send;
      return { enabled: true, handle: (m) => (got.push(m.release.version), send({ t: 'update_status', version: m.release.version, state: 'draining' })), cancel: () => {} };
    },
  });
  await api('/api/releases/1.2.0/rollout', { method: 'POST', body: { agentIds: [a.id] } });
  await waitFor(async () => (await agentState(a.id)).updateState === 'draining');
  assert.equal((await agentState(a.id)).idle, false);
  const r = await api('/api/batches', { method: 'POST', body: { agentId: a.id, steps: [{ type: 'net.mac.read' }] } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'agent_updating');

  // Báo sai phiên bản thì Master bỏ qua.
  send({ t: 'update_status', version: '1.1.0', state: 'failed', error: 'x' });
  send({ t: 'update_status', version: '1.2.0', state: 'failed', error: 'Mã sha256 không khớp' });
  const s = await waitFor(async () => ((await agentState(a.id)).updateState === 'failed' ? agentState(a.id) : null));
  assert.equal(s.updateError, 'Mã sha256 không khớp');
  assert.equal(s.idle, true);
  send({ t: 'update_status', version: '1.2.0', state: 'failed', error: 'Lý do thứ hai' });
  await sleep(150);
  assert.equal((await agentState(a.id)).updateError, 'Mã sha256 không khớp', 'giữ lý do lỗi đầu tiên');

  const n = got.length;
  const rt = await api(`/api/agents/${a.id}/update/retry`, { method: 'POST' });
  assert.equal(rt.status, 200);
  assert.equal(rt.body.updateState, 'pending');
  await waitFor(() => got.length === n + 1);
  const audit = (await api('/api/audit')).body.map((x) => x.action);
  for (const act of ['release.upload', 'release.rollout', 'agent.update_failed', 'agent.update_retry']) assert.ok(audit.includes(act), act);
});

test('ghi chú bản phát hành và tự dọn bản cũ: giữ N bản mới nhất + bản agent còn dùng; sửa ghi chú', async () => {
  // Master riêng (giữ 2 bản) để không ảnh hưởng các bản của test khác.
  const dataDir = mkdtemp('master-keep');
  const m = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent, releaseKeep: 2 });
  await m.start();
  const b = `http://127.0.0.1:${m.port}`;
  const req = async (p, { body, raw, method = raw ? 'POST' : 'GET' } = {}) => {
    const res = await fetch(b + p, {
      method,
      headers: { 'content-type': raw ? 'application/octet-stream' : 'application/json', authorization: `Bearer ${ADMIN}` },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const relDir = path.join(dataDir, 'releases');
  const versions = async () => (await req('/api/state')).body.releases.map((r) => r.version).sort(compareVersions);
  try {
    assert.equal((await req('/api/state')).body.releaseKeep, 2);
    // Ghi chú lúc đóng gói (dòng mô tả) được dùng khi không nhập ghi chú khác; ?note= trên giao diện ưu tiên hơn.
    const r1 = await req('/api/releases', { raw: fakeUpdate('1.0.0', { note: 'Ghi chú lúc đóng gói' }) });
    assert.equal(r1.status, 201, JSON.stringify(r1.body));
    assert.equal(r1.body.note, 'Ghi chú lúc đóng gói');
    assert.deepEqual(r1.body.pruned, []);
    const r2 = await req(`/api/releases?note=${encodeURIComponent('Sửa lỗi A\r\ndòng 2\u0007')}`, { raw: fakeUpdate('1.1.0', { note: 'bị ghi đè' }) });
    assert.equal(r2.body.note, 'Sửa lỗi A\ndòng 2', 'ưu tiên ?note=, bỏ ký tự điều khiển, giữ xuống dòng');
    // Agent (chưa thu hồi, kể cả offline) còn chạy 1.0.0 nên 1.0.0 được giữ dù nằm ngoài 2 bản mới nhất.
    const { body: tok } = await req('/api/enroll-tokens', { method: 'POST', body: { label: 'KEEP' } });
    const keep = await enroll({ masterUrl: b, token: tok.token, name: 'KEEP', dir: mkdtemp('agent') });
    m.db.prepare('UPDATE agents SET version = ? WHERE id = ?').run('1.0.0', keep.agentId);
    // Agent khác đang cập nhật lên 1.1.0 (lỗi, chờ Thử lại) nên 1.1.0 cũng được giữ.
    const { body: tok2 } = await req('/api/enroll-tokens', { method: 'POST', body: { label: 'TARGET' } });
    const tgt = await enroll({ masterUrl: b, token: tok2.token, name: 'TARGET', dir: mkdtemp('agent') });
    m.db.prepare("UPDATE agents SET version = '0.9.0', target_version = '1.1.0', update_state = 'failed' WHERE id = ?").run(tgt.agentId);

    const r3 = await req('/api/releases?note=', { raw: fakeUpdate('1.2.0', { note: 'bị ghi đè' }) });
    assert.equal(r3.body.note, '', 'ô ghi chú để trống trên giao diện thì không có ghi chú');
    assert.deepEqual(r3.body.pruned, []);
    assert.deepEqual(await versions(), ['1.0.0', '1.1.0', '1.2.0']);

    // Thôi dùng 1.1.0 (bản đích đã xong) và thu hồi agent chạy 1.0.0: lần tải sau xóa cả hai, kể cả file.
    m.db.prepare("UPDATE agents SET update_state = 'done', version = '1.1.0' WHERE id = ?").run(tgt.agentId);
    const r4 = await req('/api/releases', { raw: fakeUpdate('1.3.0') });
    assert.deepEqual(r4.body.pruned, [], 'TARGET đang chạy 1.1.0 nên vẫn giữ');
    m.db.prepare("UPDATE agents SET version = '1.3.0' WHERE id = ?").run(tgt.agentId);
    assert.equal((await req(`/api/agents/${keep.agentId}/revoke`, { method: 'POST' })).status, 200);
    const r5 = await req('/api/releases', { raw: fakeUpdate('1.4.0') });
    assert.deepEqual(r5.body.pruned.sort(compareVersions), ['1.0.0', '1.1.0', '1.2.0']);
    assert.deepEqual(await versions(), ['1.3.0', '1.4.0']);
    assert.deepEqual(fs.readdirSync(relDir).sort(), ['1.3.0.zip', '1.4.0.zip'], 'file của bản bị xóa cũng mất');
    const audit = (await req('/api/audit')).body.filter((x) => x.action === 'release.prune');
    assert.ok(audit.length >= 1 && audit.every((x) => x.actor === 'system'));

    // Sửa ghi chú.
    const e1 = await req('/api/releases/1.4.0/note', { method: 'PUT', body: { note: '  Sửa lỗi B  ' } });
    assert.equal(e1.status, 200);
    assert.equal(e1.body.note, 'Sửa lỗi B');
    assert.equal((await req('/api/releases/1.4.0/note', { method: 'PUT', body: { note: 'x'.repeat(600) } })).body.note.length, 500);
    assert.equal((await req('/api/releases/1.4.0/note', { method: 'PUT', body: { note: 5 } })).status, 400);
    assert.equal((await req('/api/releases/9.9.9/note', { method: 'PUT', body: { note: 'a' } })).status, 404);
    const noAuth = await fetch(b + '/api/releases/1.4.0/note', { method: 'PUT', body: '{"note":"a"}' });
    assert.equal(noAuth.status, 401);
    assert.ok((await req('/api/audit')).body.some((x) => x.action === 'release.note'));
  } finally {
    await m.stop();
  }
});

// ---------------- Bộ cập nhật của agent ----------------

/** Gọi updater.handle với lệnh tự dựng, ký bằng khóa giả; trả các trạng thái đã báo. */
function updaterHarness({ version = '1.0.0', installDir = mkdtemp('install'), fetchBody, waitIdle } = {}) {
  const k = generateKeyPair();
  const sent = [];
  const exits = [];
  let draining = false;
  const drainLog = [];
  const u = createUpdater({
    cfg: { agentId: 'id-gia', secret: 'secret-gia', masterUrl: 'http://master.gia', masterPublicKey: k.publicKey },
    version,
    log: silent,
    send: (m) => sent.push(m),
    setDraining: (v) => drainLog.push((draining = v)),
    waitIdle: waitIdle ?? (async () => true),
    installDir,
    exit: (v) => exits.push(v),
    fetch: async (url, opts) => {
      assert.equal(opts.headers['x-agent-secret'], 'secret-gia');
      return { ok: true, status: 200, arrayBuffer: async () => fetchBody };
    },
  });
  const order = (zipBuf, v, extra = {}) => {
    const release = { kind: RELEASE_KIND, version: v, sha256: crypto.createHash('sha256').update(zipBuf).digest('hex'), size: zipBuf.length, protocol: 1, createdAt: 1, publishedAt: 2, ...extra };
    return { t: 'update', release, sig: signRelease(release, k.privateKey) };
  };
  return { u, sent, exits, order, installDir, drainLog, isDraining: () => draining };
}
const zipOf = (buf) => buf.subarray(buf.indexOf(10) + 1);

test('bộ cập nhật: bản hợp lệ thì chờ rảnh, tải, kiểm, giải nén vào versions/<v>, đánh dấu .verified rồi xin khởi động lại', async () => {
  const zip = zipOf(fakeUpdate('1.0.1'));
  let idleCalls = 0;
  const h = updaterHarness({ fetchBody: zip, waitIdle: async () => (idleCalls++, await sleep(50), true) });
  await h.u.handle(h.order(zip, '1.0.1'));
  assert.equal(idleCalls, 1);
  assert.deepEqual(h.sent.map((m) => m.state), ['draining', 'downloading', 'ready']);
  assert.deepEqual(h.exits, ['1.0.1']);
  assert.ok(fs.existsSync(path.join(h.installDir, 'versions/1.0.1/agent/src/index.js')));
  assert.ok(fs.existsSync(path.join(h.installDir, 'versions/1.0.1/.verified')));
  assert.deepEqual(fs.readdirSync(path.join(h.installDir, 'versions')), ['1.0.1'], 'không còn file tạm');
});

test('bộ cập nhật: chữ ký sai, sha256 sai, không mới hơn, bản lỗi cũ, phiên bản trong gói lệch, không có bộ giám sát: báo failed, không thoát', async () => {
  const zip = zipOf(fakeUpdate('1.0.1'));
  const cases = [
    ['chữ ký sai', (h) => ({ ...h.order(zip, '1.0.1'), sig: h.order(zip, '1.0.2').sig }), /Chữ ký/],
    ['sửa sha256 sau khi ký', (h) => { const o = h.order(zip, '1.0.1'); o.release = { ...o.release, sha256: 'c'.repeat(64) }; return o; }, /Chữ ký/],
    ['sha256 không khớp gói tải về', (h) => h.order(zip, '1.0.1', { sha256: 'd'.repeat(64) }), /sha256/],
    ['kích thước lệch', (h) => h.order(zip, '1.0.1', { size: zip.length + 1 }), /Kích thước/],
    ['không mới hơn', (h) => h.order(zip, '1.0.0'), /không mới hơn/],
    ['bản cũ hơn', (h) => h.order(zip, '0.9.0'), /không mới hơn/],
  ];
  for (const [name, mk, re] of cases) {
    const h = updaterHarness({ fetchBody: zip });
    await h.u.handle(mk(h));
    const last = h.sent.at(-1);
    assert.equal(last?.state, 'failed', name);
    assert.match(last.error, re, name);
    assert.deepEqual(h.exits, [], name);
    assert.equal(h.isDraining(), false, `${name}: phải nhận việc lại`);
    assert.ok(!fs.existsSync(path.join(h.installDir, 'versions/1.0.1')), name);
  }

  const bad = updaterHarness({ fetchBody: zip });
  fs.writeFileSync(path.join(bad.installDir, 'bad-versions.json'), JSON.stringify(['1.0.1']));
  await bad.u.handle(bad.order(zip, '1.0.1'));
  assert.match(bad.sent.at(-1).error, /quay lui/);

  const lech = zipOf(fakeUpdate('1.0.1', { codeVersion: '7.7.7' }));
  const h2 = updaterHarness({ fetchBody: lech });
  await h2.u.handle(h2.order(lech, '1.0.1'));
  assert.match(h2.sent.at(-1).error, /7\.7\.7/);
  assert.ok(!fs.existsSync(path.join(h2.installDir, 'versions/1.0.1')));

  const h3 = updaterHarness({ fetchBody: zip, installDir: null });
  assert.equal(h3.u.enabled, false);
  await h3.u.handle(h3.order(zip, '1.0.1'));
  assert.match(h3.sent.at(-1).error, /bộ giám sát/);
});

test('bộ cập nhật: hủy khi đang chờ job thì thôi, nhận việc lại, không báo lỗi', async () => {
  const zip = zipOf(fakeUpdate('1.0.1'));
  let release;
  const h = updaterHarness({ fetchBody: zip, waitIdle: () => new Promise((r) => (release = r)) });
  const p = h.u.handle(h.order(zip, '1.0.1'));
  await waitFor(() => release);
  assert.equal(h.u.busy, '1.0.1');
  h.u.handle(h.order(zip, '1.0.1')); // lệnh lặp khi đang bận: bỏ qua
  h.u.cancel('1.0.1');
  release(true);
  await p;
  assert.deepEqual(h.sent.map((m) => m.state), ['draining']);
  assert.deepEqual(h.drainLog, [true, false]);
  assert.equal(h.u.busy, null);
  assert.deepEqual(h.exits, []);
});

test('đầu-cuối trong tiến trình: agent đang chạy job thì chờ xong mới tải; tải xong báo ready; chạy lại bằng bản mới thì Master đánh dấu done', async () => {
  assert.equal((await upload(fakeUpdate('1.3.0'))).status, 201);
  let finishJob;
  const tasks = {
    'net.mac.read': { timeoutMs: 10_000, run: () => new Promise((r) => (finishJob = () => r({ status: 'ok', data: { fake: true } }))) },
  };
  const a = await newAgent('UPD-CHO', { version: '1.0.0', tasks });
  const job = await api('/api/batches', { method: 'POST', body: { agentId: a.id, steps: [{ type: 'net.mac.read' }] } });
  assert.equal(job.status, 201, JSON.stringify(job.body));
  await waitFor(() => finishJob);

  await api('/api/releases/1.3.0/rollout', { method: 'POST', body: { agentIds: [a.id] } });
  await waitFor(async () => (await agentState(a.id)).updateState === 'draining');
  await sleep(300);
  assert.equal((await agentState(a.id)).updateState, 'draining', 'còn job thì chưa tải');
  assert.deepEqual(a.exits, []);
  finishJob();
  await waitFor(() => a.exits.length === 1);
  assert.deepEqual(a.exits, ['1.3.0']);
  assert.equal((await agentState(a.id)).updateState, 'ready');
  assert.ok(fs.existsSync(path.join(a.installDir, 'versions/1.3.0/.verified')));

  // Bộ giám sát sẽ chạy bản mới: giả lập bằng agent cùng danh tính, phiên bản 1.3.0.
  a.agent.stop();
  a.start('1.3.0');
  const s = await waitFor(async () => ((await agentState(a.id))?.updateState === 'done' ? agentState(a.id) : null));
  assert.equal(s.version, '1.3.0');
  assert.equal(s.idle, true);
  assert.ok((await api('/api/audit')).body.some((x) => x.action === 'agent.updated'));
});

// ---------------- Bộ giám sát (launcher.mjs) ----------------

/**
 * Thư mục cài giả: versions/<v>/agent/src/index.js là script nhỏ do test viết (không phải agent thật).
 * Script ghi một dòng vào runs.log mỗi lần chạy để test đếm.
 */
function fakeInstall(versions, current) {
  const root = mkdtemp('launch');
  for (const [v, body, verified] of versions) {
    const d = path.join(root, 'versions', v, 'agent', 'src');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(
      path.join(d, 'index.js'),
      `const fs = require('node:fs');
const path = require('node:path');
const root = process.env.OPSHUB_INSTALL_DIR;
const V = ${JSON.stringify(v)};
const runs = () => (fs.existsSync(path.join(root, 'runs.log')) ? fs.readFileSync(path.join(root, 'runs.log'), 'utf8').trim().split('\\n').filter((l) => l.startsWith(V + ' ')).length : 0);
fs.appendFileSync(path.join(root, 'runs.log'), V + ' ' + (process.env.OPSHUB_ROLLED_BACK_FROM || '-') + '\\n');
const send = (m) => process.send && process.send(m);
${body}
`,
    );
    fs.writeFileSync(path.join(root, 'versions', v, 'agent', 'package.json'), '{"type":"commonjs"}');
    if (verified) fs.writeFileSync(path.join(root, 'versions', v, '.verified'), '{}');
  }
  if (current) fs.writeFileSync(path.join(root, 'current.json'), JSON.stringify(current));
  return root;
}
function runLauncher(root, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [LAUNCHER, '--root', root, '--config', path.join(root, 'agent.config.json')], {
      env: { ...process.env, OPSHUB_LAUNCHER_BACKOFF_MS: '50', OPSHUB_LAUNCHER_HANG_MS: '20000', ...env },
    });
    children.push(p);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    const timer = setTimeout(() => p.kill(), 20_000);
    p.on('exit', (code) => {
      clearTimeout(timer);
      const log = fs.existsSync(path.join(root, 'runs.log')) ? fs.readFileSync(path.join(root, 'runs.log'), 'utf8').trim().split('\n') : [];
      const read = (f) => (fs.existsSync(path.join(root, f)) ? JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')) : null);
      resolve({ code, out, runs: log, current: read('current.json'), bad: read('bad-versions.json') });
    });
  });
}
const UPDATE_TO = (nv) => `send({ t: 'alive' }); send({ t: 'connected' }); setTimeout(() => { send({ t: 'update-ready', version: '${nv}' }); setTimeout(() => process.exit(10), 50); }, 100);`;
const CONNECT_THEN_EXIT0 = `send({ t: 'alive' }); send({ t: 'connected' }); setTimeout(() => process.exit(0), 200);`;

test('bộ giám sát: agent thoát mã 10 thì đổi sang bản mới đã kiểm; bản mới nối được thì xóa bản quá cũ', async () => {
  const root = fakeInstall(
    [
      ['0.9.0', 'process.exit(0);'],
      ['1.0.0', `if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { ${UPDATE_TO('1.0.1')} }`],
      ['1.0.1', CONNECT_THEN_EXIT0, true],
    ],
    { version: '1.0.0', previous: '0.9.0' },
  );
  const r = await runLauncher(root);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.runs, ['1.0.0 -', '1.0.1 -']);
  assert.deepEqual(r.current, { version: '1.0.1', previous: '1.0.0', trial: false });
  assert.deepEqual(fs.readdirSync(path.join(root, 'versions')).sort(), ['1.0.0', '1.0.1'], 'giữ bản hiện tại + bản trước');
});

test('bộ giám sát: mã 10 nhưng bản mới chưa được kiểm (.verified) thì chạy lại bản cũ', async () => {
  const root = fakeInstall(
    [
      ['1.0.0', `if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { ${UPDATE_TO('1.0.1')} }`],
      ['1.0.1', CONNECT_THEN_EXIT0, false],
    ],
    { version: '1.0.0', previous: null },
  );
  const r = await runLauncher(root);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.runs, ['1.0.0 -', '1.0.0 -']);
  assert.equal(r.current.version, '1.0.0');
});

test('bộ giám sát: bản mới chết liên tục khi chạy thử thì quay về bản trước, ghi bản lỗi, báo lý do cho bản cũ', async () => {
  const root = fakeInstall(
    [
      ['1.0.0', `if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { ${UPDATE_TO('1.0.1')} }`],
      ['1.0.1', 'process.exit(5);', true],
    ],
    { version: '1.0.0', previous: null },
  );
  const r = await runLauncher(root);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.runs, ['1.0.0 -', '1.0.1 -', '1.0.1 -', '1.0.1 -', '1.0.0 1.0.1']);
  assert.deepEqual(r.bad, ['1.0.1']);
  assert.equal(r.current.version, '1.0.0');
});

test('bộ giám sát: bản mới không nối được Master trong thời gian thử thì bị tắt và quay về bản trước', async () => {
  const root = fakeInstall(
    [
      ['1.0.0', `if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { ${UPDATE_TO('1.0.1')} }`],
      ['1.0.1', `send({ t: 'alive' }); setInterval(() => send({ t: 'alive' }), 100);`, true],
    ],
    { version: '1.0.0', previous: null },
  );
  const r = await runLauncher(root, { OPSHUB_LAUNCHER_TRIAL_MS: '800' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.runs, ['1.0.0 -', '1.0.1 -', '1.0.0 1.0.1']);
  assert.deepEqual(r.bad, ['1.0.1']);
  assert.match(r.out, /không nối được Master/);
});

test('bộ giám sát: agent treo (hết tín hiệu alive) thì bị tắt và chạy lại', async () => {
  const root = fakeInstall([['1.0.0', `if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { send({ t: 'alive' }); setInterval(() => {}, 1000); }`]], {
    version: '1.0.0',
    previous: null,
  });
  const r = await runLauncher(root, { OPSHUB_LAUNCHER_HANG_MS: '600' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(r.runs, ['1.0.0 -', '1.0.0 -']);
  assert.match(r.out, /không phản hồi/);
});

test('bộ giám sát: chết bất thường thì chạy lại; mã 1, 3 (lỗi cấu hình, đã có agent chạy) thì thoát theo, không chạy lại', async () => {
  const crash = fakeInstall([['1.0.0', `if (runs() > 2) { ${CONNECT_THEN_EXIT0} } else { process.exit(7); }`]], null);
  const r = await runLauncher(crash);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.runs.length, 3, 'không có current.json vẫn chọn được bản mới nhất');

  for (const code of [1, 3]) {
    const root = fakeInstall([['1.0.0', `process.exit(${code});`]], { version: '1.0.0', previous: null });
    const x = await runLauncher(root);
    assert.equal(x.code, code);
    assert.equal(x.runs.length, 1);
  }
  const empty = mkdtemp('launch-rong');
  const e = await runLauncher(empty);
  assert.equal(e.code, 2);
  assert.match(e.out, /Không tìm thấy bản agent/);
});

test('bộ giám sát: agent sập (mã 4) thì chạy lại; thoát mã lạ thì ghi last-crash.json thay agent; sập liên tục thì nghỉ', async () => {
  // Mã 4: agent đã tự ghi lý do -> bộ giám sát chạy lại, không ghi đè.
  const dataDir = mkdtemp('launch-data');
  const D = JSON.stringify(dataDir);
  const sap4 = fakeInstall(
    [['1.0.0', `send({ t: 'data-dir', dir: ${D} }); if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { fs.writeFileSync(path.join(${D}, 'last-crash.json'), JSON.stringify({ at: Date.now(), message: 'agent tự ghi' })); setTimeout(() => process.exit(4), 100); }`]],
    { version: '1.0.0', previous: null },
  );
  const r4 = await runLauncher(sap4);
  assert.equal(r4.code, 0, r4.out);
  assert.equal(r4.runs.length, 2, 'mã 4 được chạy lại');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'last-crash.json'), 'utf8')).message, 'agent tự ghi');

  // Mã lạ (không kịp ghi lý do): bộ giám sát ghi thay vào thư mục agent đã báo.
  const dataDir2 = mkdtemp('launch-data');
  const D2 = JSON.stringify(dataDir2);
  const sap7 = fakeInstall([['1.0.0', `send({ t: 'data-dir', dir: ${D2} }); if (runs() > 1) { ${CONNECT_THEN_EXIT0} } else { setTimeout(() => process.exit(7), 100); }`]], {
    version: '1.0.0',
    previous: null,
  });
  const r7 = await runLauncher(sap7);
  assert.equal(r7.code, 0, r7.out);
  const c = JSON.parse(fs.readFileSync(path.join(dataDir2, 'last-crash.json'), 'utf8'));
  assert.equal(c.kind, 'launcher');
  assert.match(c.message, /mã 7/);
  assert.equal(c.version, '1.0.0');

  // Sập 5 lần trong khoảng theo dõi: nghỉ lâu hơn (ở đây 1,5 giây) rồi mới chạy lại.
  const loop = fakeInstall([['1.0.0', `if (runs() > 5) { ${CONNECT_THEN_EXIT0} } else { process.exit(4); }`]], { version: '1.0.0', previous: null });
  const t0 = Date.now();
  const rl = await runLauncher(loop, { OPSHUB_LAUNCHER_CRASH_PAUSE_MS: '1500' });
  assert.equal(rl.code, 0, rl.out);
  assert.equal(rl.runs.length, 6);
  assert.match(rl.out, /sập 5 lần/);
  assert.ok(Date.now() - t0 >= 1500, 'có nghỉ');
});

// ---------------- Đầu-cuối với gói thật ----------------

test('đầu-cuối: gói thật 3.0.0 chạy qua bộ giám sát, tải lên bản 3.0.1, chỉ định cập nhật, agent tự đổi sang 3.0.1', async () => {
  const out = mkdtemp('release');
  const p300 = packAgent({ master: base, out, withNode: false, dataDir: 'du-lieu', version: '3.0.0', warn: silent });
  const p301 = packAgent({ master: base, out, withNode: false, dataDir: 'du-lieu', version: '3.0.1', warn: silent });
  const x = mkdtemp('unzip');
  assert.equal(spawnSync(TAR, ['-x', '-f', p300.zip, '-C', x]).status, 0);
  const pkg = path.join(x, PACK_NAME);

  const { body } = await api('/api/enroll-tokens', { method: 'POST', body: { name: 'UPD-GOI' } });
  const p = spawn(process.execPath, [path.join(pkg, 'launcher/launcher.mjs'), '--config', path.join(pkg, 'agent.config.json')], { cwd: pkg });
  children.push(p);
  let text = '';
  p.stdout.on('data', (d) => (text += d));
  p.stderr.on('data', (d) => (text += d));
  await waitFor(() => text.includes('Mã enroll'));
  p.stdin.write(body.token + '\n');
  const ag = await waitFor(async () => (await api('/api/state')).body.agents.find((a) => a.name === 'UPD-GOI' && a.online));
  assert.equal(ag.version, '3.0.0');
  assert.equal(ag.selfUpdate, true);

  assert.equal((await upload(fs.readFileSync(p301.update))).status, 201);
  const ro = await api('/api/releases/3.0.1/rollout', { method: 'POST', body: { agentIds: [ag.id] } });
  assert.deepEqual(ro.body.targeted, [ag.id], JSON.stringify(ro.body));

  const done = await waitFor(async () => {
    const a = await agentState(ag.id);
    return a?.online && a.updateState === 'done' ? a : null;
  }, 30_000).catch((e) => assert.fail(`${e.message}\n${text}`));
  assert.equal(done.version, '3.0.1');
  // Master đánh dấu xong ngay khi agent mới chào; bộ giám sát ghi trial: false ngay sau đó (chờ một chút).
  const cur = await waitFor(() => {
    const c = JSON.parse(fs.readFileSync(path.join(pkg, 'current.json'), 'utf8'));
    return c.trial === false ? c : null;
  });
  assert.deepEqual(cur, { version: '3.0.1', previous: '3.0.0', trial: false });
  assert.match(text, /Đổi sang bản 3\.0\.1/);
  p.kill();
});
