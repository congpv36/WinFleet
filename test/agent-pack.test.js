// Test đóng gói agent (zip) và lệnh `start` của bản đóng gói: lần đầu hỏi mã enroll, khóa chống chạy hai agent,
// cấu hình agent.config.json. Chạy với Master thật trong tiến trình test; không mở app hay trang web thật.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';
import { acquireLock } from '../apps/agent/src/lock.js';
import { ensureEnrolled, expandEnv, loadConfig, applyMachineConfig, MAX_ENROLL_TRIES } from '../apps/agent/src/start.js';
import { closeHint } from '../apps/agent/src/agent.js';
import { packAgent, findForbidden, loadPackConfig, PACK_NAME } from '../scripts/pack-agent.js';
import { CLOSE } from '@opshub/shared';

const ADMIN = 'test-admin-token';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    await sleep(50);
  }
}

let master;
let base;
const children = [];
const api = async (p, { method = 'GET', body } = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const newToken = async (name) => (await api('/api/enroll-tokens', { method: 'POST', body: { name } })).body.token;
const agentNamed = async (name) => (await api('/api/state')).body.agents.find((a) => a.name === name);

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir: mkdtemp('master'), adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
});

after(async () => {
  for (const c of children) c.kill();
  await master.stop();
  await sleep(100);
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

/** ask giả: trả lần lượt các câu trả lời, ghi lại câu hỏi. */
function fakeAsk(answers) {
  const asked = [];
  return { asked, ask: async (q) => (asked.push(q), answers.length ? answers.shift() : null) };
}

test('start lần đầu: chỉ hỏi mã enroll, dùng tên do Master đặt; lần sau không hỏi', async () => {
  const dir = path.join(mkdtemp('id'), 'agent');
  const out = [];
  const a = fakeAsk([await newToken('MAY-GIA-01')]);
  assert.equal(await ensureEnrolled({ dir, masterUrl: base, ask: a.ask, print: (s) => out.push(s), hostname: 'HOST-KHONG-DUNG' }), true);
  assert.deepEqual(a.asked, ['Mã enroll: '], 'không hỏi tên máy');
  assert.ok(fs.existsSync(path.join(dir, 'agent.json')));
  assert.ok(await agentNamed('MAY-GIA-01'));
  assert.ok(!(await agentNamed('HOST-KHONG-DUNG')), 'tên máy Windows không thay được tên Master đặt');
  assert.ok(out.some((s) => s.includes('Đã đăng ký với tên "MAY-GIA-01" do Master đặt')), out.join('\n'));

  const b = fakeAsk([]);
  assert.equal(await ensureEnrolled({ dir, masterUrl: base, ask: b.ask, print: silent }), true);
  assert.equal(b.asked.length, 0, 'đã có danh tính thì không hỏi');
});

test('start: mã trống thì hỏi lại', async () => {
  const dir = path.join(mkdtemp('id'), 'agent');
  const a = fakeAsk(['  ', await newToken('MAY-GIA-02')]);
  assert.equal(await ensureEnrolled({ dir, masterUrl: base, ask: a.ask, print: silent }), true);
  assert.equal(a.asked.length, 2);
  assert.ok(await agentNamed('MAY-GIA-02'));
});

test(`start: sai mã enroll thì báo lỗi, hỏi lại, quá ${MAX_ENROLL_TRIES} lần thì dừng`, async () => {
  const dir = path.join(mkdtemp('id'), 'agent');
  const out = [];
  const a = fakeAsk(['ma-sai-1', 'ma-sai-dai-hon-muoi-sau-ky-tu', 'ma-sai-3', 'khong-duoc-hoi-toi']);
  assert.equal(await ensureEnrolled({ dir, masterUrl: base, ask: a.ask, print: (s) => out.push(s) }), false);
  assert.equal(a.asked.length, MAX_ENROLL_TRIES);
  assert.ok(out.some((s) => /Enroll thất bại \(400\): Mã enroll sai/.test(s)), out.join('\n'));
  assert.ok(out.some((s) => /Enroll thất bại \(401\): Mã enroll sai, đã dùng hoặc hết hạn/.test(s)), out.join('\n'));
  assert.ok(!fs.existsSync(path.join(dir, 'agent.json')));
});

test('start: Master không nối được thì báo rõ; đóng cửa sổ (hết đầu vào) thì dừng', async () => {
  const dir = path.join(mkdtemp('id'), 'agent');
  const out = [];
  const a = fakeAsk(['ma-bat-ky']);
  assert.equal(await ensureEnrolled({ dir, masterUrl: 'http://127.0.0.1:1', ask: a.ask, print: (s) => out.push(s) }), false);
  assert.ok(out.some((s) => s.includes('Không nối được Master tại http://127.0.0.1:1')), out.join('\n'));
});

test('khóa: agent thứ hai cùng danh tính bị từ chối; khóa của tiến trình đã chết được dọn', () => {
  const dir = mkdtemp('lock');
  const first = acquireLock(dir);
  assert.equal(first.ok, true);
  const second = acquireLock(dir, process.pid + 1);
  assert.deepEqual(second, { ok: false, pid: process.pid });
  first.release();
  assert.ok(!fs.existsSync(path.join(dir, 'agent.lock')));

  fs.writeFileSync(path.join(dir, 'agent.lock'), '2147483646'); // pid không tồn tại
  const again = acquireLock(dir);
  assert.equal(again.ok, true);
  again.release();
});

test('agent.config.json: mở rộng %LOCALAPPDATA%, đường dẫn tương đối, cấu hình máy; sai thì báo lỗi', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\gia\\AppData\\Local', OPSHUB_PLAYWIN_EXE: undefined };
  assert.equal(expandEnv('%localappdata%\\OpsHub\\agent', env), 'C:\\Users\\gia\\AppData\\Local\\OpsHub\\agent');
  assert.equal(expandEnv('%KHONG_CO%\\x', env), '%KHONG_CO%\\x');

  const d = mkdtemp('cfg');
  const file = path.join(d, 'agent.config.json');
  fs.writeFileSync(file, JSON.stringify({ masterUrl: 'http://10.0.0.5:8080', dataDir: 'du-lieu', playwinExe: 'D:\\PlayWin\\PlayWin.exe' }));
  const cfg = loadConfig(file, env);
  assert.equal(cfg.dataDir, path.join(d, 'du-lieu'));
  const envOut = {};
  applyMachineConfig(cfg, envOut);
  assert.equal(envOut.OPSHUB_PLAYWIN_EXE, 'D:\\PlayWin\\PlayWin.exe');
  applyMachineConfig({ playwinExe: 'E:\\khac.exe' }, envOut);
  assert.equal(envOut.OPSHUB_PLAYWIN_EXE, 'D:\\PlayWin\\PlayWin.exe', 'biến môi trường đặt sẵn được ưu tiên');

  fs.writeFileSync(file, JSON.stringify({ masterUrl: 'ftp://x' }));
  assert.throws(() => loadConfig(file, env), /masterUrl/);
  fs.writeFileSync(file, '{hỏng');
  assert.throws(() => loadConfig(file, env), /Không đọc được file cấu hình/);
});

test('thông báo khi Master đóng kết nối: thu hồi, sai danh tính, trùng danh tính', () => {
  assert.match(closeHint(CLOSE.REVOKED, 'Xóa thư mục X.'), /THU HỒI.*Xóa thư mục X\./);
  assert.match(closeHint(CLOSE.AUTH_FAILED), /không nhận danh tính/);
  assert.match(closeHint(CLOSE.REPLACED), /CÙNG danh tính/);
  assert.equal(closeHint(1006), null);
});

test('đóng gói: zip chỉ có phần agent, không có danh tính; giải nén ra chạy qua bộ giám sát được, agent thứ hai bị chặn', async () => {
  const out = mkdtemp('release');
  const warns = [];
  const r = packAgent({ master: base, out, withNode: false, dataDir: 'du-lieu-thu', version: '9.8.7', note: '  Bản thử: sửa lỗi A  ', warn: (s) => warns.push(s) });
  assert.equal(path.basename(r.zip), 'opshub-agent-v9.8.7.zip');
  assert.equal(path.basename(r.update), 'opshub-agent-9.8.7.update');
  const upd = fs.readFileSync(r.update);
  const nl = upd.indexOf(10);
  assert.deepEqual({ ...JSON.parse(upd.subarray(0, nl)), createdAt: 0 }, { format: 'opshub-agent-update', version: '9.8.7', protocol: 1, createdAt: 0, note: 'Bản thử: sửa lỗi A' });
  assert.equal(upd.subarray(nl + 1, nl + 5).toString('latin1'), 'PK\x03\x04', 'sau dòng mô tả là file zip');
  assert.throws(() => packAgent({ master: base, out, withNode: false, version: '1.2' }), /x\.y\.z/);
  assert.throws(() => packAgent({ master: base, out, withNode: false, note: 'x'.repeat(501) }), /--note/);
  assert.throws(() => packAgent({ master: base, out, withNode: false, note: null }), /--note/);
  assert.ok(warns.length === 1, 'Master localhost phải có cảnh báo');
  assert.throws(() => packAgent({ master: 'khong-phai-url', out, withNode: false }), /--master/);

  const x = mkdtemp('unzip');
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  assert.equal(spawnSync(tar, ['-x', '-f', r.zip, '-C', x]).status, 0);
  const pkg = path.join(x, PACK_NAME);
  for (const f of ['Run-Agent.bat', 'HUONG-DAN.txt', 'agent.config.json', 'current.json', 'launcher/launcher.mjs', ...['agent/src/index.js', 'agent/package.json', 'node_modules/@opshub/shared/src/index.js', 'node_modules/ws/package.json', 'node_modules/playwright-core/package.json'].map((p) => 'versions/9.8.7/' + p)]) {
    assert.ok(fs.existsSync(path.join(pkg, f)), `thiếu ${f}`);
  }
  assert.match(fs.readFileSync(path.join(pkg, 'versions/9.8.7/agent/src/version.js'), 'utf8'), /'9\.8\.7'/, '--version ghi đè phiên bản trong gói');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pkg, 'current.json'), 'utf8')), { version: '9.8.7', previous: null });
  for (const f of ['apps', 'test', 'docs', 'node', 'app']) assert.ok(!fs.existsSync(path.join(pkg, f)), `không được có ${f}`);
  assert.deepEqual(findForbidden(pkg), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pkg, 'agent.config.json'), 'utf8')), { masterUrl: base, dataDir: 'du-lieu-thu' });
  assert.match(fs.readFileSync(path.join(pkg, 'Run-Agent.bat'), 'utf8'), /launcher\.mjs" --config/);

  // Chạy bản giải nén như Run-Agent.bat: bộ giám sát chạy agent (node trong máy test thay cho node.exe kèm theo).
  const token = await newToken('PACK-GIA');
  const start = () =>
    spawn(process.execPath, [path.join(pkg, 'launcher/launcher.mjs'), '--config', path.join(pkg, 'agent.config.json')], { cwd: pkg });
  const p1 = start();
  children.push(p1);
  let text = '';
  p1.stdout.on('data', (d) => (text += d));
  p1.stderr.on('data', (d) => (text += d));
  await waitFor(() => text.includes('Mã enroll'));
  p1.stdin.write(token + '\n');
  const ag = await waitFor(async () => {
    const a = await agentNamed('PACK-GIA');
    return a?.online ? a : null;
  });
  assert.ok(ag.capabilities.includes('net.mac.read'));
  assert.equal(ag.version, '9.8.7');
  assert.equal(ag.selfUpdate, true, 'chạy dưới bộ giám sát thì tự cập nhật được');
  assert.ok(fs.existsSync(path.join(pkg, 'du-lieu-thu', 'agent.json')), 'danh tính nằm ở dataDir của cấu hình');

  const p2 = spawnSync(process.execPath, [path.join(pkg, 'launcher/launcher.mjs'), '--config', path.join(pkg, 'agent.config.json')], { cwd: pkg, input: '', encoding: 'utf8', timeout: 15000 });
  assert.equal(p2.status, 3, p2.stdout + p2.stderr);
  assert.match(p2.stderr, /Agent đang chạy rồi/);
  p1.kill();
});

test('pack.config.json: đọc địa chỉ Master; không có file thì rỗng; file hỏng hoặc còn IP_MASTER thì báo lỗi', () => {
  const d = mkdtemp('packcfg');
  const f = path.join(d, 'pack.config.json');
  assert.deepEqual(loadPackConfig(f), {});
  fs.writeFileSync(f, JSON.stringify({ masterUrl: ' http://10.0.0.9:8080 ', dataDir: '%LOCALAPPDATA%\\OpsHub\\agent' }));
  assert.deepEqual(loadPackConfig(f), { masterUrl: 'http://10.0.0.9:8080', dataDir: '%LOCALAPPDATA%\\OpsHub\\agent', out: undefined });
  fs.writeFileSync(f, '{hỏng');
  assert.throws(() => loadPackConfig(f), /Không đọc được/);
  assert.throws(() => packAgent({ master: 'http://IP_MASTER:8080', out: d, withNode: false }), /IP_MASTER/);
  assert.equal(JSON.parse(fs.readFileSync('pack.config.example.json', 'utf8')).masterUrl, 'http://IP_MASTER:8080', 'file mẫu chỉ có địa chỉ giả');
});
