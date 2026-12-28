export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
export const wallClock = (state) => {
  const shifted = new Date((state?.serverTime ?? Date.now()) + (state?.clock?.offsetMin ?? -new Date().getTimezoneOffset()) * 60_000).toISOString();
  return { date: shifted.slice(0, 10), time: shifted.slice(11, 16) };
};
export const zoneLabel = (state) => {
  const m = state?.clock?.offsetMin ?? -new Date().getTimezoneOffset();
  const a = Math.abs(m);
  return `UTC${m < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
};
export const emptyWhen = () => ({ kind: 'once', date: '', time: '', days: [], graceMin: '15' });

export const whenOf = (s) => ({ kind: s.rule.kind, date: s.rule.date ?? '', time: s.rule.time, days: s.rule.days ?? [], graceMin: String(s.graceMin) });
export const ruleOf = (w) =>
  w.kind === 'once' ? { kind: 'once', date: w.date, time: w.time } : w.kind === 'daily' ? { kind: 'daily', time: w.time } : { kind: 'weekly', time: w.time, days: w.days };

export function whenErrors(w, clock) {
  const e = {};
  if (!/^\d{2}:\d{2}$/.test(w.time)) e.time = 'schedule.needTime';
  if (w.kind === 'once') {
    if (!w.date) e.date = 'schedule.needDate';
    else if (!e.time && `${w.date} ${w.time}` <= `${clock.date} ${clock.time}`) e.date = 'schedule.past';
  }
  if (w.kind === 'weekly' && !w.days.length) e.days = 'schedule.needDays';
  const g = Number(w.graceMin);
  if (!Number.isInteger(g) || g < 1 || g > 240) e.graceMin = 'schedule.badGrace';
  return Object.keys(e).length ? e : null;
}

export function ruleText(rule, t) {
  if (rule.kind === 'once') return t('schedule.textOnce', { time: rule.time, date: rule.date.split('-').reverse().join('/') });
  if (rule.kind === 'daily') return t('schedule.textDaily', { time: rule.time });
  return t('schedule.textWeekly', { time: rule.time, days: rule.days.map((d) => t(`schedule.day${d}`)).join(', ') });
}

export function scheduleStatus(s) {
  if (s.waiting) return { key: 'waiting', tone: 'amber', live: true };
  if (s.enabled) return { key: 'active', tone: 'green' };
  if (s.pauseReason === 'user') return { key: 'paused', tone: 'gray' };
  if (s.pauseReason) return { key: 'stopped', tone: 'red' };
  return { key: 'done', tone: 'gray' };
}

export const scheduleNeedsCheck = (s) => s.last?.state === 'missed' || (!!s.pauseReason && s.pauseReason !== 'user');
