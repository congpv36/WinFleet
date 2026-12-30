import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { MasterLock } from './database/master-lock.js';

const OWN_FILES = ['releases', 'schedule.key', 'opshub.db', 'opshub.db-shm', 'opshub.db-wal'];

const url = process.env.DATABASE_URL;
const dataDir = path.resolve(process.env.DATA_DIR ?? './data');
if (!url) {
  console.error('Thiếu DATABASE_URL (xem .env.example)');
  process.exit(1);
}
if (!process.argv.includes('--yes')) {
  console.log(`Lệnh này XÓA HẾT dữ liệu Master: tài khoản, agent, job, lịch, mẫu, nhật ký, bản cập nhật và khóa ký.
  Cơ sở dữ liệu: ${new URL(url).pathname.slice(1)}
  Thư mục:       ${dataDir}
Chắc chắn thì chạy: npm run db:reset -- --yes`);
  process.exit(1);
}

const lock = new MasterLock(url, () => {}, () => {});
try {
  await lock.acquire(0);
  for (const f of OWN_FILES) fs.rmSync(path.join(dataDir, f), { recursive: true, force: true });
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.end();
  console.log('Đã xóa sạch dữ liệu Master. Tạo lại tài khoản bằng npm run user:create; các agent cũ phải enroll lại.');
} catch (e) {
  const err = e as { code?: string; message?: string };
  const busy = ['EBUSY', 'EPERM', 'EACCES'].includes(err.code ?? '');
  console.error(`Không xóa được: ${busy ? 'Master đang chạy, hãy tắt Master rồi thử lại' : (err.message ?? err)}`);
  process.exitCode = 1;
} finally {
  await lock.release();
}
