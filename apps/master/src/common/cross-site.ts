import type { Request } from 'express';
import { AppError } from './app-error.js';

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

function sameHost(origin: string, host: string | undefined): boolean {
  try {
    return new URL(origin).host === host?.toLowerCase();
  } catch {
    return false;
  }
}

export function rejectCrossSite(req: Request): void {
  if (SAFE_METHODS.includes(req.method)) return;
  const site = req.headers['sec-fetch-site'];
  const { origin, host } = req.headers;
  if ((site && site !== 'same-origin' && site !== 'none') || (origin && !sameHost(origin, host))) {
    throw new AppError(403, 'cross_site', 'Yêu cầu đến từ trang web khác nên bị chặn');
  }
}
