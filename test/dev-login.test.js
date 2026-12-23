// Test chế độ dev tự đăng nhập giao diện Master (OPSHUB_DEV_AUTOLOGIN=1).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createMaster } from '../apps/master/src/server.js';

const ADMIN = 'test-admin-token';
const masters = [];
const dirs = [];

async function startMaster(devAutoLogin) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opshub-dev-'));
  dirs.push(dataDir);
  const m = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: ADMIN, devAutoLogin, log: () => {} });
  await m.start();
  masters.push(m);
  return m.port;
}

/** GET /api/dev-login với Host tùy chọn (fetch không cho đặt Host nên dùng http.request). */
function devLogin(port, host = `127.0.0.1:${port}`) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/dev-login', headers: { host } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body || 'null') }));
    });
    req.on('error', reject);
    req.end();
  });
}

after(async () => {
  for (const m of masters) await m.stop();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

test('dev-login mặc định TẮT: 404, không lộ token', async () => {
  const port = await startMaster(false);
  const r = await devLogin(port);
  assert.equal(r.status, 404);
  assert.ok(!JSON.stringify(r.body).includes(ADMIN));
});

test('dev-login bật: localhost nhận token; Host lạ (DNS rebinding) bị chặn', async () => {
  const port = await startMaster(true);
  assert.deepEqual((await devLogin(port)).body, { token: ADMIN });
  assert.deepEqual((await devLogin(port, `localhost:${port}`)).body, { token: ADMIN });

  const evil = await devLogin(port, `evil.example.com:${port}`);
  assert.equal(evil.status, 403);
  assert.ok(!JSON.stringify(evil.body).includes(ADMIN));
});
