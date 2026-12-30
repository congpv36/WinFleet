import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { AppError } from './common/app-error.js';
import { dataSourceOptions } from './database/data-source-options.js';
import { AuditService } from './modules/audit/audit.service.js';
import { UsersService } from './modules/users/users.service.js';

const HELP = `Cách dùng (chạy trên máy Master):
  npm run user:create -- <tên đăng nhập> [admin|operator|viewer]   (mặc định admin)
  npm run user:reset -- <tên đăng nhập>                            (cấp mật khẩu tạm mới, mở khóa tài khoản)`;

const [command, username, role = 'admin'] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !username || !['create', 'reset'].includes(command)) {
  console.error(url ? HELP : 'Thiếu DATABASE_URL (xem .env.example)');
  process.exit(1);
}

const ds = new DataSource(dataSourceOptions(url));
try {
  await ds.initialize();
  const users = new UsersService(ds, new AuditService(ds));
  let result;
  if (command === 'create') result = await users.create({ username, role }, 'console');
  else {
    const user = await users.findByUsername(username);
    if (!user) throw new AppError(404, 'user_not_found', 'Không tìm thấy người dùng');
    result = await users.resetPassword(user.id, 'console', { enable: true });
  }
  console.log(`Tên đăng nhập: ${result.user.username}
Vai trò:       ${result.user.role}
Mật khẩu tạm:  ${result.password}
Mật khẩu này chỉ hiện một lần; lần đăng nhập đầu sẽ phải đổi.`);
} catch (e) {
  console.error(`Không thực hiện được: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  if (ds.isInitialized) await ds.destroy();
}
