import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError } from '../../common/app-error.js';
import { type AuthContext, actorOf } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { permissionsOf } from '../../common/permissions.js';
import { MasterConfig } from '../../config/master-config.js';
import { AuditService } from '../audit/audit.service.js';
import { checkNewPassword, verifyPassword } from '../users/password.js';
import type { User } from '../users/user.entity.js';
import { UsersService, normalizeUsername } from '../users/users.service.js';
import { LoginThrottle } from './login-throttle.js';
import { SessionsService } from './sessions.service.js';

const LOOPBACK_IPS = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-real-ip', 'via'];

const accountView = (u: User) => ({ id: u.id, username: u.username, role: u.role, permissions: permissionsOf(u.role), mustChangePassword: u.mustChangePassword });

@Injectable()
export class AuthService {
  private readonly throttle = new LoginThrottle();

  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {}

  async session(req: Request) {
    const auth = await this.sessions.resolve(req);
    if (auth) return { user: accountView(auth.user) };
    return { user: null, needsSetup: await this.users.isEmpty(), devLogin: this.config.devAutoLogin };
  }

  async login(body: JsonBody, req: Request, res: Response) {
    const username = normalizeUsername(body.username).slice(0, 64);
    const ip = req.ip ?? '';
    const succeeded = this.throttle.begin(username, ip);
    const user = await this.users.findByUsername(username);
    if (!(await verifyPassword(body.password, user?.passwordHash))) {
      await this.audit.write(user ? actorOf(user) : 'unknown', 'auth.login_failed', { ip });
      throw new AppError(401, 'invalid_login', 'Sai tên đăng nhập hoặc mật khẩu');
    }
    succeeded();
    if (user!.disabled) throw new AppError(403, 'account_disabled', 'Tài khoản đã bị khóa, liên hệ quản trị');
    return this.enter(user!, req, res, 'auth.login');
  }

  async devLogin(req: Request, res: Response) {
    if (!this.config.devAutoLogin) throw new AppError(404, 'not_found', 'Không tìm thấy');
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
    const viaProxy = PROXY_HEADERS.some((h) => req.headers[h] !== undefined);
    if (viaProxy || !LOOPBACK_IPS.includes(req.socket.remoteAddress ?? '') || !LOCAL_HOSTS.includes(host)) {
      throw new AppError(403, 'forbidden', 'Tự đăng nhập chỉ dùng được trên chính máy Master (localhost)');
    }
    const user = await this.users.firstAdmin();
    if (!user) throw new AppError(409, 'no_admin', 'Chưa có tài khoản quản trị');
    return this.enter(user, req, res, 'auth.dev_login');
  }

  private async enter(user: User, req: Request, res: Response, action: string) {
    await this.sessions.open(user, req, res);
    await this.audit.write(actorOf(user), action, { ip: req.ip ?? '' });
    return { user: accountView(user) };
  }

  async logout({ user, tokenHash }: AuthContext, res: Response): Promise<void> {
    await this.sessions.close(tokenHash, res);
    await this.audit.write(actorOf(user), 'auth.logout');
  }

  async changePassword({ user, tokenHash }: AuthContext, body: JsonBody, req: Request, res: Response) {
    const succeeded = this.throttle.begin(user.username, req.ip ?? '');
    if (!(await verifyPassword(body.current, user.passwordHash))) throw new AppError(400, 'wrong_password', 'Mật khẩu hiện tại không đúng');
    succeeded();
    const next = checkNewPassword(body.next, user.username);
    if (next === body.current) throw new AppError(400, 'same_password', 'Mật khẩu mới phải khác mật khẩu hiện tại');
    const updated = await this.users.setPassword(user, next, { mustChange: false, keepSession: tokenHash });
    await this.sessions.close(tokenHash, res);
    return this.enter(updated, req, res, 'auth.password_change');
  }
}
