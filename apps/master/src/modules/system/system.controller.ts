import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { AppError } from '../../common/app-error.js';
import { Public } from '../../common/auth.js';
import { MasterConfig } from '../../config/master-config.js';

const LOOPBACK_IPS = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

@Public()
@Controller('api')
export class SystemController {
  constructor(private readonly config: MasterConfig) {}

  @Get('health')
  health() {
    return { ok: true };
  }

  @Get('dev-login')
  devLogin(@Req() req: Request) {
    if (!this.config.devAutoLogin) throw new AppError(404, 'not_found', 'Không tìm thấy');
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    if (!LOOPBACK_IPS.includes(req.socket.remoteAddress ?? '') || !LOCAL_HOSTS.includes(host)) {
      throw new AppError(403, 'forbidden', 'Tự đăng nhập chỉ dùng được trên chính máy Master (localhost)');
    }
    return { token: this.config.adminToken };
  }
}
