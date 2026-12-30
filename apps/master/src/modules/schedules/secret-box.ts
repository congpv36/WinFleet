import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface SecretBox {
  seal(id: string, value: unknown): string;
  open(id: string, sealed: string): unknown;
}

export function createSecretBox(dataDir: string): SecretBox {
  const dir = path.resolve(dataDir);
  const file = path.join(dir, 'schedule.key');
  let key: Buffer | null = null;
  const load = (create: boolean): Buffer => {
    if (key) return key;
    if (create && !fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
    }
    const k = fs.readFileSync(file);
    if (k.length !== 32) throw new Error('schedule.key không hợp lệ');
    return (key = k);
  };
  return {
    seal(id, value) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', load(true), iv);
      c.setAAD(Buffer.from(id));
      const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
    },
    open(id, sealed) {
      const b = Buffer.from(sealed, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', load(false), b.subarray(0, 12));
      d.setAAD(Buffer.from(id));
      d.setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
    },
  };
}
