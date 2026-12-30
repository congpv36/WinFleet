import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomToken } from '@opshub/shared';
import { DataSource, type EntityManager, Not } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import type { JsonBody } from '../../common/body.js';
import { isUniqueViolation } from '../../common/error.filter.js';
import { type Role, isRole } from '../../common/permissions.js';
import { isUuid } from '../../common/text.js';
import { AuditService } from '../audit/audit.service.js';
import { Session } from '../auth/session.entity.js';
import { hashPassword } from './password.js';
import { User } from './user.entity.js';

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export const normalizeUsername = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

const readRole = (v: unknown): Role => {
  if (!isRole(v)) throw new AppError(400, 'invalid_role', 'Vai trò không hợp lệ');
  return v;
};

export const userView = (u: User) => ({
  id: u.id,
  username: u.username,
  role: u.role,
  disabled: u.disabled,
  mustChangePassword: u.mustChangePassword,
  createdAt: u.createdAt,
  lastLoginAt: u.lastLoginAt,
});

@Injectable()
export class UsersService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list() {
    return (await this.ds.manager.find(User, { order: { username: 'ASC' } })).map(userView);
  }

  isEmpty(): Promise<boolean> {
    return this.ds.manager.exists(User).then((x) => !x);
  }

  findByUsername(username: unknown): Promise<User | null> {
    return this.ds.manager.findOneBy(User, { username: normalizeUsername(username).replaceAll('\u0000', '') });
  }

  firstAdmin(): Promise<User | null> {
    return this.ds.manager.findOne(User, { where: { role: 'admin', disabled: false }, order: { createdAt: 'ASC' } });
  }

  private async get(id: string, em: EntityManager = this.ds.manager): Promise<User> {
    const user = isUuid(id) ? await em.findOneBy(User, { id }) : null;
    if (!user) throw new AppError(404, 'user_not_found', 'Không tìm thấy người dùng');
    return user;
  }

  async create(body: JsonBody, actor: string) {
    const username = normalizeUsername(body.username);
    if (!USERNAME_RE.test(username)) {
      throw new AppError(400, 'invalid_username', 'Tên đăng nhập cần 3-32 ký tự: chữ không dấu, số, dấu chấm, gạch ngang, gạch dưới');
    }
    const role = readRole(body.role);
    const password = randomToken(12);
    const id = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    try {
      await this.ds.manager.insert(User, { id, username, role, passwordHash, mustChangePassword: true, disabled: false, createdAt: Date.now() });
    } catch (e) {
      throw isUniqueViolation(e) ? new AppError(409, 'username_taken', 'Tên đăng nhập này đã có người dùng') : e;
    }
    await this.audit.write(actor, 'user.create', { username, role });
    return { user: userView(await this.get(id)), password };
  }

  async update(id: string, body: JsonBody, self: User, actor: string) {
    const target = await this.get(id);
    if (target.id === self.id) throw new AppError(409, 'own_account', 'Không tự đổi vai trò hoặc khóa tài khoản của chính mình');
    const role = body.role === undefined ? target.role : readRole(body.role);
    if (body.disabled !== undefined && typeof body.disabled !== 'boolean') throw new AppError(400, 'bad_request', 'Yêu cầu không hợp lệ');
    const disabled = body.disabled ?? target.disabled;
    await this.ds.transaction(async (em) => {
      const admins = await em.find(User, { where: { role: 'admin', disabled: false }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } });
      if (!admins.some((a) => a.id === self.id)) throw new AppError(403, 'forbidden', 'Bạn không có quyền làm việc này');
      await em.update(User, { id }, { role, disabled });
      if (disabled) await em.delete(Session, { userId: id });
      await this.audit.write(actor, 'user.update', { username: target.username, role, disabled }, em);
    });
    return userView(await this.get(id));
  }

  async resetPassword(id: string, actor: string, { enable = false } = {}) {
    const target = await this.get(id);
    const password = randomToken(12);
    await this.setPassword(target, password, { mustChange: true, keepSession: null });
    if (enable) await this.ds.manager.update(User, { id }, { disabled: false });
    await this.audit.write(actor, 'user.reset_password', { username: target.username });
    return { user: userView(await this.get(id)), password };
  }

  async setPassword(user: User, password: string, o: { mustChange: boolean; keepSession: string | null }): Promise<User> {
    const passwordHash = await hashPassword(password);
    await this.ds.transaction(async (em) => {
      await em.update(User, { id: user.id }, { passwordHash, mustChangePassword: o.mustChange });
      await em.delete(Session, { userId: user.id, ...(o.keepSession ? { tokenHash: Not(o.keepSession) } : {}) });
    });
    return { ...user, passwordHash, mustChangePassword: o.mustChange };
  }
}
