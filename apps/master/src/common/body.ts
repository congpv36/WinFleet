import type { NextFunction, Request, Response } from 'express';
import type { Log } from '../config/master-config.js';
import { AppError } from './app-error.js';
import { sendError } from './error.filter.js';

export type JsonBody = Record<string, unknown>;

const MAX_JSON = 100 * 1024;
const RAW_ROUTES = new Set(['POST /api/releases']);

export async function readRaw(req: Request, max: number, message = 'File quá lớn'): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > max) {
      req.resume();
      throw new AppError(413, 'too_large', message);
    }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: Request): Promise<JsonBody> {
  const raw = await readRaw(req, MAX_JSON, 'Nội dung quá lớn');
  if (!raw.length) return {};
  try {
    const v: unknown = JSON.parse(raw.toString('utf8'));
    if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error();
    return v as JsonBody;
  } catch {
    throw new AppError(400, 'bad_json', 'JSON không hợp lệ');
  }
}

export const apiMiddleware = (log: Log) => async (req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api/')) return next();
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(req.method) && !RAW_ROUTES.has(`${req.method} ${req.path}`);
  try {
    req.body = hasBody ? await readJson(req) : {};
  } catch (e) {
    return sendError(res, e, log);
  }
  next();
};
