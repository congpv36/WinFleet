import { isVersion } from '@opshub/shared';
import { AppError } from '../../common/app-error.js';

export const MAX_RELEASE = 64 * 1024 * 1024;
const UPDATE_FORMAT = 'opshub-agent-update';
const MAX_NOTE = 500;

export interface UpdateHeader {
  version: string;
  protocol?: unknown;
  createdAt?: unknown;
  note?: unknown;
}

export const cleanNote = (s: unknown): string =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NOTE)
    .toWellFormed();

const bad = (message: string) => new AppError(400, 'bad_update_file', message);

export function parseUpdateFile(buf: Buffer): { header: UpdateHeader; zip: Buffer } {
  const nl = buf.subarray(0, 4096).indexOf(0x0a);
  let header;
  try {
    if (nl < 0) throw new Error();
    header = JSON.parse(buf.subarray(0, nl).toString('utf8'));
  } catch {
    throw bad('Không phải file cập nhật agent (.update) hợp lệ');
  }
  if (header?.format !== UPDATE_FORMAT || !isVersion(header.version)) throw bad('File cập nhật thiếu thông tin phiên bản hợp lệ');
  const zip = buf.subarray(nl + 1);
  if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) throw bad('Phần nội dung của file cập nhật không phải zip');
  return { header, zip };
}
