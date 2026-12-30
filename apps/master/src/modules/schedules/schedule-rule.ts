export const DEFAULT_GRACE_MIN = 15;
export const MAX_GRACE_MIN = 240;

export type Rule =
  | { kind: 'once'; date: string; time: string }
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; time: string; days: number[] };
export type RuleResult = { ok: true; rule: Rule } | { ok: false; error: string };

const parseTime = (s: unknown): [number, number] | null => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? ''));
  return m ? [Number(m[1]), Number(m[2])] : null;
};

const parseDate = (s: unknown): [number, number, number] | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
  if (!m) return null;
  const parts: [number, number, number] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  return new Date(Date.UTC(...parts)).toISOString().slice(0, 10) === s ? parts : null;
};

export function validateRule(input: unknown): RuleResult {
  const bad = (error: string): RuleResult => ({ ok: false, error });
  if (!input || typeof input !== 'object' || Array.isArray(input)) return bad('Thiếu thời gian chạy');
  const rule = input as Record<string, unknown>;
  if (parseTime(rule.time) === null) return bad('Giờ phải có dạng HH:MM');
  const time = String(rule.time);
  if (rule.kind === 'once') {
    if (parseDate(rule.date) === null) return bad('Ngày không hợp lệ');
    return { ok: true, rule: { kind: 'once', date: String(rule.date), time } };
  }
  if (rule.kind === 'daily') return { ok: true, rule: { kind: 'daily', time } };
  if (rule.kind === 'weekly') {
    const days = Array.isArray(rule.days) ? [...new Set<number>(rule.days)].sort((a, b) => a - b) : [];
    if (!days.length || !days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) return bad('Chọn ít nhất một thứ trong tuần');
    return { ok: true, rule: { kind: 'weekly', time, days } };
  }
  return bad('Kiểu lịch không hợp lệ');
}

export function nextRun(rule: Rule, after: number): number | null {
  const [hour, minute] = parseTime(rule.time)!;
  if (rule.kind === 'once') {
    const t = new Date(...parseDate(rule.date)!, hour, minute).getTime();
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
