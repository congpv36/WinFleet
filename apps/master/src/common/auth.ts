import { type ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import type { User } from '../modules/users/user.entity.js';
import type { Permission } from './permissions.js';

export const ACCESS = 'winfleet:access';
export type Access = { kind: 'public' } | { kind: 'signed-in' } | { kind: 'permission'; permission: Permission };

export interface AuthContext {
  user: User;
  tokenHash: string;
}
export type AuthedRequest = Request & { auth?: AuthContext };

export const Public = () => SetMetadata(ACCESS, { kind: 'public' } satisfies Access);
export const SignedIn = () => SetMetadata(ACCESS, { kind: 'signed-in' } satisfies Access);
export const RequirePermission = (permission: Permission) => SetMetadata(ACCESS, { kind: 'permission', permission } satisfies Access);

export const actorOf = (user: { username: string }): string => `user:${user.username}`;

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().auth!);
export const Actor = createParamDecorator((_: unknown, ctx: ExecutionContext) => actorOf(ctx.switchToHttp().getRequest<AuthedRequest>().auth!.user));
