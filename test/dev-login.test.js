import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from './helpers/master.js';

const masters = [];
const dirs = [];

async function startMaster(devAutoLogin, adminToken = 'phien-gia') {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opshub-dev-'));
  dirs.push(dataDir);
  const m = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken, devAutoLogin, log: () => {} });
  await m.start();
  masters.push(m);
  return m.port;
}

function devLogin(port, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/auth/dev-login', headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body || 'null'), cookie: res.headers['set-cookie']?.[0] }));
    });
    req.on('error', reject);
    req.end();
  });
}

after(async () => {
  for (const m of masters) await m.stop();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('dev-login mặc định TẮT: 404, không cấp phiên', async () => {
  const r = await devLogin(await startMaster(false));
  assert.equal(r.status, 404);
  assert.equal(r.cookie, undefined);
});

test('dev-login bật: localhost được cấp phiên quản trị; Host lạ và yêu cầu qua proxy bị chặn', async () => {
  const port = await startMaster(true);
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
    const r = await devLogin(port, { host });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'admin');
    const state = await fetch(`http://127.0.0.1:${port}/api/state`, { headers: { cookie: r.cookie.split(';')[0] } });
    assert.equal(state.status, 200);
  }
  for (const headers of [{ host: `evil.example.com:${port}` }, { 'x-forwarded-for': '203.0.113.9' }, { forwarded: 'for=203.0.113.9' }]) {
    const r = await devLogin(port, headers);
    assert.equal(r.status, 403);
    assert.equal(r.cookie, undefined);
  }
});

test('dev-login bật nhưng chưa có quản trị: 409, không tự tạo tài khoản', async () => {
  const r = await devLogin(await startMaster(true, null));
  assert.equal(r.status, 409);
  assert.equal(r.body.error, 'no_admin');
});
