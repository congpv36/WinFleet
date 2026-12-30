import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { MasterConfig, type Log } from '../config/master-config.js';
import { AppError } from './app-error.js';

const UNIQUE_VIOLATION = '23505';

export const isUniqueViolation = (e: unknown): boolean =>
  e instanceof QueryFailedError && (e.driverError as { code?: string })?.code === UNIQUE_VIOLATION;

function toAppError(e: unknown, log: Log): AppError {
  if (e instanceof AppError) return e;
  if (isUniqueViolation(e)) return new AppError(409, 'conflict', 'Dữ liệu vừa bị thay đổi ở nơi khác, hãy thử lại');
  if (e instanceof HttpException && e.getStatus() === 404) return new AppError(404, 'not_found', 'Không có API này');
  if (e instanceof HttpException && e.getStatus() < 500) return new AppError(e.getStatus(), 'bad_request', 'Yêu cầu không hợp lệ');
  log('Lỗi không mong đợi:', e);
  return new AppError(500, 'internal', 'Lỗi máy chủ');
}

export function sendError(res: Response, e: unknown, log: Log): void {
  const err = toAppError(e, log);
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (err.status === 413) res.setHeader('connection', 'close');
  res.status(err.status).json({ error: err.code, message: err.message });
}

@Injectable()
@Catch()
export class ErrorFilter implements ExceptionFilter {
  constructor(private readonly config: MasterConfig) {}

  catch(e: unknown, host: ArgumentsHost): void {
    sendError(host.switchToHttp().getResponse<Response>(), e, this.config.log);
  }
}
