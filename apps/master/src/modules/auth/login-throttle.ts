import { AppError } from '../../common/app-error.js';

interface Rule {
  free: number;
  baseMs: number;
  maxMs: number;
}
interface Entry {
  count: number;
  blockedUntil: number;
  at: number;
}

const MINUTE = 60_000;
const FORGET_MS = 60 * MINUTE;
const MAX_ENTRIES = 10_000;
const RULES = {
  pair: { free: 5, baseMs: MINUTE / 2, maxMs: 15 * MINUTE },
  ip: { free: 20, baseMs: MINUTE / 2, maxMs: 15 * MINUTE },
  user: { free: 30, baseMs: MINUTE / 6, maxMs: MINUTE },
} satisfies Record<string, Rule>;

export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  begin(username: string, ip: string): () => void {
    const now = this.now();
    this.prune(now);
    const keys: [string, Rule][] = [
      [`pair:${username}|${ip}`, RULES.pair],
      [`ip:${ip}`, RULES.ip],
      [`user:${username}`, RULES.user],
    ];
    const wait = Math.max(...keys.map(([k]) => (this.entries.get(k)?.blockedUntil ?? 0) - now));
    if (wait > 0) {
      throw new AppError(429, 'too_many_attempts', `Đăng nhập sai quá nhiều lần, thử lại sau ${Math.ceil(wait / 1000)} giây`);
    }
    for (const [k, rule] of keys) {
      const count = (this.entries.get(k)?.count ?? 0) + 1;
      const over = count - rule.free;
      const blockedUntil = over >= 0 ? now + Math.min(rule.baseMs * 2 ** Math.min(over, 10), rule.maxMs) : 0;
      this.entries.set(k, { count, blockedUntil, at: now });
    }
    return () => {
      this.entries.delete(keys[0][0]);
      for (const [k] of keys.slice(1)) {
        const e = this.entries.get(k);
        if (e) this.entries.set(k, { ...e, count: Math.max(0, e.count - 1), blockedUntil: 0 });
      }
    };
  }

  private prune(now: number): void {
    for (const [k, e] of this.entries) if (now - e.at > FORGET_MS) this.entries.delete(k);
    for (const k of this.entries.keys()) {
      if (this.entries.size <= MAX_ENTRIES) break;
      this.entries.delete(k);
    }
  }
}
