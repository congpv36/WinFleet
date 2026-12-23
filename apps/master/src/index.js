import path from 'node:path';
import { randomToken } from '@opshub/shared';
import { createMaster } from './server.js';

let adminToken = process.env.ADMIN_TOKEN;
let generated = false;
if (!adminToken) {
  adminToken = randomToken(18);
  generated = true;
}

const master = createMaster({
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(process.env.DATA_DIR ?? './data'),
  heartbeatMs: Number(process.env.HEARTBEAT_MS ?? 30_000),
  releaseKeep: Number(process.env.RELEASE_KEEP ?? 5),
  adminToken,
  devAutoLogin: process.env.OPSHUB_DEV_AUTOLOGIN === '1',
});

await master.start();

if (process.env.OPSHUB_DEV_AUTOLOGIN === '1') {
  console.log('CHẾ ĐỘ DEV: mở http://localhost:' + master.port + ' trên chính máy này sẽ tự đăng nhập (không cần token).');
}

if (generated) {
  console.log('\nChưa đặt ADMIN_TOKEN nên đã sinh tạm token cho lần chạy này:');
  console.log(`  ${adminToken}`);
  console.log('Đặt biến môi trường ADMIN_TOKEN để dùng token cố định.\n');
}

const shutdown = async () => {
  await master.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
