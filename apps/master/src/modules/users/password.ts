import crypto from 'node:crypto';
import { AppError } from '../../common/app-error.js';

const MIN_LENGTH = 12;
const MAX_LENGTH = 128;
const COST = { memory: 65536, passes: 3, parallelism: 1 };
const TAG_LENGTH = 32;

type Cost = typeof COST;

const derive = (password: string, nonce: Buffer, cost: Cost): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    crypto.argon2('argon2id', { message: password.normalize('NFKC'), nonce, tagLength: TAG_LENGTH, ...cost }, (e, key) => (e ? reject(e) : resolve(key)));
  });

const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await derive(password, salt, COST);
  return `$argon2id$v=19$m=${COST.memory},t=${COST.passes},p=${COST.parallelism}$${b64(salt)}$${b64(key)}`;
}

const HASH_RE = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/;
const DUMMY = `$argon2id$v=19$m=${COST.memory},t=${COST.passes},p=${COST.parallelism}$${b64(Buffer.alloc(16))}$${b64(Buffer.alloc(TAG_LENGTH))}`;

export async function verifyPassword(password: unknown, stored: string | null | undefined): Promise<boolean> {
  const m = HASH_RE.exec(stored ?? DUMMY);
  if (!m || typeof password !== 'string' || !password || password.length > MAX_LENGTH) return false;
  const expected = Buffer.from(m[5], 'base64');
  const key = await derive(password, Buffer.from(m[4], 'base64'), { memory: Number(m[1]), passes: Number(m[2]), parallelism: Number(m[3]) });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected) && !!stored;
}

export function checkNewPassword(password: unknown, username: string): string {
  if (typeof password !== 'string' || password.length < MIN_LENGTH || password.length > MAX_LENGTH) {
    throw new AppError(400, 'weak_password', `Mật khẩu mới cần ${MIN_LENGTH}-${MAX_LENGTH} ký tự`);
  }
  if (password.toLowerCase().includes(username) || new Set(password).size < 5) {
    throw new AppError(400, 'weak_password', 'Mật khẩu mới quá dễ đoán: không chứa tên đăng nhập, không lặp ít ký tự');
  }
  return password;
}
