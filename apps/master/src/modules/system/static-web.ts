import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../../common/app-error.js';
import { sendError } from '../../common/error.filter.js';
import type { Log } from '../../config/master-config.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};
const NOT_BUILT_HTML = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>WinFleet Master</title>
<body><h1>Chưa build giao diện</h1><p>Chạy <code>npm run build:web</code> (hoặc <code>npm run master</code>, lệnh này tự build) rồi tải lại trang.</p></body></html>`;
const CSP = "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'";
const isFile = (p: string) => fs.existsSync(p) && fs.statSync(p).isFile();

function serve(req: Request, res: Response, webDir: string): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError(405, 'method_not_allowed');
  const headers = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' };
  const index = path.join(webDir, 'index.html');
  let rel: string;
  try {
    rel = decodeURIComponent(req.path.slice(1));
  } catch {
    throw new AppError(400, 'bad_path', 'Đường dẫn không hợp lệ');
  }
  let file = rel ? path.resolve(webDir, rel) : index;
  if (!file.startsWith(webDir + path.sep)) throw new AppError(404, 'not_found', 'Không tìm thấy trang');
  if (!isFile(file)) {
    if (path.extname(rel)) throw new AppError(404, 'not_found', 'Không tìm thấy trang');
    file = index;
  }
  if (!isFile(file)) {
    res.writeHead(503, { ...headers, 'content-type': MIME['.html'], 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : NOT_BUILT_HTML);
    return;
  }
  const immutable = file.startsWith(path.join(webDir, 'assets') + path.sep);
  res.writeHead(200, {
    ...headers,
    'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
}

export const staticWeb = (webDir: string, log: Log) => (req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api/')) return next();
  try {
    serve(req, res, webDir);
  } catch (e) {
    sendError(res, e, log);
  }
};
