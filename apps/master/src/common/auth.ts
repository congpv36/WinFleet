import { type CanActivate, type ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { safeEqualHex, sha256 } from '@opshub/shared';
import type { Request } from 'express';
import { MasterConfig } from '../config/master-config.js';
import { AppError } from './app-error.js';

const PUBLIC = 'winfleet:public';
type AuthedRequest = Request & { actor?: string };

export const Public = () => SetMetadata(PUBLIC, true);

export const Actor = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().actor ?? 'admin');

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly adminHash: string;

  constructor(
    private readonly reflector: Reflector,
    config: MasterConfig,
  ) {
    this.adminHash = sha256(config.adminToken);
  }

  canActivate(ctx: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token || !safeEqualHex(sha256(token), this.adminHash)) {
      throw new AppError(401, 'unauthorized', 'Sai hoặc thiếu admin token');
    }
    req.actor = 'admin';
    return true;
  }
}
