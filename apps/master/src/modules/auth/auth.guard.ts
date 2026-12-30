import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ACCESS, type Access, type AuthedRequest } from '../../common/auth.js';
import { AppError } from '../../common/app-error.js';
import { rejectCrossSite } from '../../common/cross-site.js';
import { permissionsOf } from '../../common/permissions.js';
import { SessionsService } from './sessions.service.js';

const forbidden = () => new AppError(403, 'forbidden', 'Bạn không có quyền làm việc này');

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    rejectCrossSite(req);
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [ctx.getHandler(), ctx.getClass()]);
    if (access?.kind === 'public') return true;
    const auth = await this.sessions.resolve(req);
    if (!auth) throw new AppError(401, 'unauthorized', 'Chưa đăng nhập hoặc phiên đã hết hạn');
    req.auth = auth;
    if (!access) throw forbidden();
    if (access.kind === 'signed-in') return true;
    if (auth.user.mustChangePassword) throw new AppError(403, 'password_change_required', 'Cần đổi mật khẩu trước khi dùng tiếp');
    if (!permissionsOf(auth.user.role).includes(access.permission)) throw forbidden();
    return true;
  }
}
