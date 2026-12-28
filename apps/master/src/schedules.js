import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_GRACE_MIN = 15;
export const MAX_GRACE_MIN = 240;

const parseTime = (s) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
};
const parseDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return new Date(Date.UTC(...parts)).toISOString().slice(0, 10) === s ? parts : null;
};

export function validateRule(rule) {
  const bad = (error) => ({ ok: false, error });
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return bad('Thiếu thời gian chạy');
  if (parseTime(rule.time) === null) return bad('Giờ phải có dạng HH:MM');
  if (rule.kind === 'once') {
    if (parseDate(rule.date) === null) return bad('Ngày không hợp lệ');
    return { ok: true, rule: { kind: 'once', date: rule.date, time: rule.time } };
  }
  if (rule.kind === 'daily') return { ok: true, rule: { kind: 'daily', time: rule.time } };
  if (rule.kind === 'weekly') {
    const days = Array.isArray(rule.days) ? [...new Set(rule.days)].sort((a, b) => a - b) : [];
    if (!days.length || !days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) return bad('Chọn ít nhất một thứ trong tuần');
    return { ok: true, rule: { kind: 'weekly', time: rule.time, days } };
  }
  return bad('Kiểu lịch không hợp lệ');
}

export function nextRun(rule, after) {
  const [hour, minute] = parseTime(rule.time);
  if (rule.kind === 'once') {
    const t = new Date(...parseDate(rule.date), hour, minute).getTime();
    return t > after ? t : null;
  }
  const from = new Date(after);
  for (let i = 0; i <= 7; i++) {
    const day = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hour, minute);
    const t = day.getTime();
    const weekday = day.getDay() || 7;
    if (t > after && (rule.kind === 'daily' || rule.days.includes(weekday))) return t;
  }
  return null;
}

export const masterClock = (now = Date.now()) => ({
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  offsetMin: -new Date(now).getTimezoneOffset(),
});

export function createSecretBox(dataDir) {
  const file = path.join(path.resolve(dataDir), 'schedule.key');
  let key = null;
  const load = (create) => {
    if (key) return key;
    if (create && !fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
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
