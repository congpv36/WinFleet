import fs from 'node:fs';
import path from 'node:path';

export const EXIT_CRASH = 4;

const PENDING = 'last-crash.json';
const SENT = 'last-crash.sent.json';

export function describeError(err) {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err) ?? String(err));
  const where =
    String(e.stack ?? '')
      .split('\n')
      .slice(1)
      .map((l) => l.trim())
      .find(Boolean) ?? null;
  return { message: String(e.message || e.name || 'Lỗi không rõ').slice(0, 300), where: where ? where.slice(0, 200) : null };
}

export function writeCrash(dir, info) {
  try {
    fs.writeFileSync(path.join(dir, PENDING), JSON.stringify({ at: Date.now(), ...info }));
    return true;
  } catch {
    return false;
  }
}

function read(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return c && typeof c === 'object' && Number.isFinite(c.at) ? c : null;
  } catch {
    return null;
  }
}

export const pendingCrash = (dir) => read(path.join(dir, PENDING));

export function lastCrash(dir) {
  const a = read(path.join(dir, PENDING));
  const b = read(path.join(dir, SENT));
  if (!a) return b;
  if (!b) return a;
  return a.at >= b.at ? a : b;
}

export function markCrashSent(dir) {
  try {
    fs.renameSync(path.join(dir, PENDING), path.join(dir, SENT));
  } catch {
  }
}
