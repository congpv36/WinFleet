import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomToken, sha256 } from '@opshub/shared';
import type { Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import type { AuthContext } from '../../common/auth.js';
import { MasterConfig } from '../../config/master-config.js';
import { User } from '../users/user.entity.js';
import { Session } from './session.entity.js';

const HOUR = 3_600_000;
export const IDLE_MS = 12 * HOUR;
export const LIFETIME_MS = 7 * 24 * HOUR;
const TOUCH_MS = 60_000;
const COOKIE = 'winfleet_session';
const POLLING = 'GET /api/state';

function readCookie(req: Request): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim() || null;
  }
  return null;
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly config: MasterConfig,
  ) {}

  async open(user: User, req: Request, res: Response): Promise<void> {
    const token = randomToken(32);
    const now = Date.now();
    await this.ds.transaction(async (em) => {
      const fresh = await em.findOne(User, { where: { id: user.id }, lock: { mode: 'pessimistic_write' } });
      if (!fresh || fresh.disabled || fresh.passwordHash !== user.passwordHash) {
        throw new AppError(401, 'invalid_login', 'Tài khoản vừa được thay đổi, hãy đăng nhập lại');
      }
      await em.insert(Session, { tokenHash: sha256(token), userId: user.id, createdAt: now, lastSeenAt: now, expiresAt: now + LIFETIME_MS, ip: req.ip ?? null });
      await em.update(User, { id: user.id }, { lastLoginAt: now });
    });
    res.cookie(COOKIE, token, { ...this.cookieOptions(), maxAge: LIFETIME_MS });
  }

  async resolve(req: Request): Promise<AuthContext | null> {
    const token = readCookie(req);
    if (!token) return null;
    const tokenHash = sha256(token);
    const s = await this.ds.manager.findOne(Session, { where: { tokenHash }, relations: { user: true } });
    const now = Date.now();
    if (!s?.user || s.user.disabled || s.expiresAt <= now || s.lastSeenAt + IDLE_MS <= now) return null;
    if (now - s.lastSeenAt > TOUCH_MS && `${req.method} ${req.path}` !== POLLING) {
      await this.ds.manager.update(Session, { tokenHash }, { lastSeenAt: now });
    }
    return { user: s.user, tokenHash };
  }

  async close(tokenHash: string, res: Response): Promise<void> {
    await this.ds.manager.delete(Session, { tokenHash });
    res.clearCookie(COOKIE, this.cookieOptions());
  }

  async deleteExpired(): Promise<void> {
    const now = Date.now();
    await this.ds.manager
      .createQueryBuilder()
      .delete()
      .from(Session)
      .where('expires_at <= :now OR last_seen_at <= :idle', { now: new Date(now), idle: new Date(now - IDLE_MS) })
      .execute();
  }

  private cookieOptions() {
    return { httpOnly: true, sameSite: 'strict', secure: this.config.cookieSecure, path: '/' } as const;
  }
}
