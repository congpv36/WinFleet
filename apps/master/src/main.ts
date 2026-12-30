import { type Master, startMaster } from './master.js';

const env = process.env;
const devAutoLogin = env.OPSHUB_DEV_AUTOLOGIN === '1';

function explain(e: unknown): string {
  const err = e as { code?: string; message?: string };
  if (err?.code === 'ECONNREFUSED') return 'Không nối được PostgreSQL. Kiểm tra dịch vụ PostgreSQL đang chạy và DATABASE_URL trong file .env';
  if (err?.code === '28P01') return 'Sai tài khoản hoặc mật khẩu PostgreSQL trong DATABASE_URL (file .env)';
  if (err?.code === 'EADDRINUSE') return `Cổng ${env.PORT ?? 8080} đang có chương trình khác dùng`;
  return err?.message ?? String(e);
}

let master: Master;
try {
  master = await startMaster({
    databaseUrl: env.DATABASE_URL ?? '',
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? '0.0.0.0',
    dataDir: env.DATA_DIR ?? './data',
    heartbeatMs: Number(env.HEARTBEAT_MS ?? 30_000),
    releaseKeep: Number(env.RELEASE_KEEP ?? 5),
    devAutoLogin,
    cookieSecure: env.COOKIE_SECURE === '1',
    trustProxy: env.TRUST_PROXY === '1',
  });
} catch (e) {
  console.error(`Không khởi động được Master: ${explain(e)}`);
  process.exit(1);
}

if (devAutoLogin) {
  console.log(`CHẾ ĐỘ DEV: mở http://localhost:${master.port} trên chính máy này sẽ tự đăng nhập bằng tài khoản quản trị đầu tiên.`);
}
if (await master.needsSetup()) {
  console.log('\nChưa có tài khoản nào. Mở cửa sổ khác trong thư mục này và chạy:');
  console.log('  npm run user:create -- <tên đăng nhập>\n');
}

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  await master.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
