// Test dòng trạng thái tóm tắt của agent (tiêu đề cửa sổ): định dạng, và agent thật báo trạng thái khi nối, chạy việc, mất kết nối.
// Chỉ dùng dữ liệu giả, Master chạy trong tiến trình test; tác vụ giả, không đụng máy thật.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CLOSE } from '@opshub/shared';
import { createMaster } from '../apps/master/src/server.js';
import { createAgent } from '../apps/agent/src/agent.js';
import { enroll } from '../apps/agent/src/enroll.js';
import { formatStatus } from '../apps/agent/src/status.js';

const ADMIN = 'test-admin-token';
const silent = () => {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-${p}-`));
  tmp.push(d);
  return d;
};
after(() => {
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});
async function waitFor(fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor: quá thời gian');
    await sleep(20);
  }
}

const base = { name: 'SRV-01', version: '0.2.0', conn: 'connected', attempt: 0, closeCode: null, running: [], queued: 0, update: null, lastJob: null };

test('định dạng dòng trạng thái: kết nối, việc đang chạy, cập nhật, việc cuối, phiên bản', () => {
  assert.equal(formatStatus(base), 'WinFleet Agent | SRV-01 | Đã nối Master | Rảnh | v0.2.0');
  const at = new Date(2026, 11, 22, 9, 5).getTime();
  assert.equal(
    formatStatus({ ...base, running: ['app.playwin.login', 'web.viva88.credit'], queued: 1, lastJob: { type: 'net.mac.read', status: 'ok', at } }),
    'WinFleet Agent | SRV-01 | Đã nối Master | Đang chạy 2 việc: app.playwin.login, web.viva88.credit (+1 chờ) | Việc cuối: net.mac.read xong lúc 09:05 | v0.2.0',
  );
  assert.match(formatStatus({ ...base, lastJob: { type: 'x', status: 'needs_human', at } }), /Việc cuối: x cần người lúc 09:05/);
  assert.match(formatStatus({ ...base, lastJob: { type: 'x', status: 'fail', at } }), /Việc cuối: x lỗi/);
  // Chưa nối lần nào thì chưa biết tên trên Master.
  assert.equal(formatStatus({ ...base, name: null, conn: 'connecting' }), 'WinFleet Agent | Đang nối Master... | Rảnh | v0.2.0');
  assert.match(formatStatus({ ...base, conn: 'reconnecting', attempt: 1, closeCode: 1006 }), /\| Mất kết nối, đang nối lại \|/);
  assert.match(formatStatus({ ...base, conn: 'reconnecting', attempt: 3, closeCode: 1006 }), /đang nối lại \(lần 3\)/);
  assert.match(formatStatus({ ...base, conn: 'reconnecting', closeCode: CLOSE.REVOKED }), /BỊ THU HỒI/);
  assert.match(formatStatus({ ...base, conn: 'reconnecting', closeCode: CLOSE.AUTH_FAILED }), /không nhận danh tính/);
  assert.match(formatStatus({ ...base, conn: 'reconnecting', closeCode: CLOSE.REPLACED }), /Trùng danh tính/);
  assert.match(formatStatus({ ...base, running: ['a'], update: { version: '0.2.1', state: 'draining' } }), /Cập nhật lên 0\.2\.1: chờ 1 việc xong/);
  assert.match(formatStatus({ ...base, update: { version: '0.2.1', state: 'draining' } }), /Cập nhật lên 0\.2\.1: chuẩn bị/);
  assert.match(formatStatus({ ...base, update: { version: '0.2.1', state: 'downloading' } }), /Đang tải bản 0\.2\.1/);
  assert.match(formatStatus({ ...base, update: { version: '0.2.1', state: 'ready' } }), /Khởi động lại sang bản 0\.2\.1/);
});

test('agent báo trạng thái: nối Master (có tên), chạy việc, việc cuối, mất kết nối thì đang nối lại', async () => {
  const master = createMaster({ port: 0, host: '127.0.0.1', dataDir: mkdtemp('master'), adminToken: ADMIN, heartbeatMs: 200, sweepMs: 100, log: silent });
  await master.start();
  const url = `http://127.0.0.1:${master.port}`;
  const api = async (p, body) => {
    const res = await fetch(url + p, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
  };
  const { token } = await api('/api/enroll-tokens', { name: 'TT-01' });
  const dir = mkdtemp('agent');
  const cfg = await enroll({ masterUrl: url, token, name: 'TT-01', dir });

  const seen = [];
  let release;
  const gate = new Promise((r) => (release = r));
  const agent = createAgent({
    dir,
    version: '9.9.9',
    log: silent,
    reconnectMinMs: 50,
    reconnectMaxMs: 100,
    // Tác vụ giả: chờ tới khi test cho chạy tiếp, để thấy trạng thái "đang chạy".
    tasks: { 'net.mac.read': { run: async () => (await gate, { status: 'ok', data: {} }) } },
    onStatus: (s) => seen.push(s),
  });
  try {
    agent.start();
    await waitFor(() => seen.at(-1)?.conn === 'connected');
    assert.equal(seen[0].conn, 'connecting', 'trước khi Master chào: đang nối');
    assert.equal(seen.at(-1).name, 'TT-01', 'tên lấy từ Master');
    assert.equal(formatStatus(seen.at(-1)), 'WinFleet Agent | TT-01 | Đã nối Master | Rảnh | v9.9.9');

    await api('/api/jobs', { agentId: cfg.agentId, type: 'net.mac.read' });
    await waitFor(() => seen.at(-1)?.running.length === 1);
    assert.match(formatStatus(seen.at(-1)), /Đang chạy 1 việc: net\.mac\.read/);
    release();
    await waitFor(() => seen.at(-1)?.lastJob && seen.at(-1).running.length === 0);
    assert.equal(seen.at(-1).lastJob.type, 'net.mac.read');
    assert.equal(seen.at(-1).lastJob.status, 'ok');
    assert.match(formatStatus(seen.at(-1)), /\| Rảnh \| Việc cuối: net\.mac\.read xong lúc \d\d:\d\d \|/);

    await master.stop();
    await waitFor(() => seen.at(-1)?.conn === 'reconnecting');
    assert.match(formatStatus(seen.at(-1)), /Mất kết nối, đang nối lại/);
  } finally {
    agent.stop();
    await master.stop().catch(() => {});
  }
});
