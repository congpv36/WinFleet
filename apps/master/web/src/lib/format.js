export function makeFormat(t, locale) {
  const dateTime = (ts) => (ts ? new Date(ts).toLocaleString(locale) : '—');
  return {
    dateTime,
    zoneTime: (ts, timeZone) => (ts ? new Date(ts).toLocaleString(locale, { timeZone, dateStyle: 'short', timeStyle: 'short' }) : '—'),
    time: (ts) => (ts ? new Date(ts).toLocaleTimeString(locale) : '—'),
    num: (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '?' : Number(v).toLocaleString(locale)),
    ago(ts, now = Date.now()) {
      if (!ts) return '—';
      const s = Math.max(0, Math.round((now - ts) / 1000));
      if (s < 5) return t('time.justNow');
      if (s < 60) return t('time.secondsAgo', { n: s });
      if (s < 3600) return t('time.minutesAgo', { n: Math.floor(s / 60) });
      if (s < 86400) return t('time.hoursAgo', { n: Math.floor(s / 3600) });
      return dateTime(ts);
    },
    duration(ms) {
      if (ms === null || ms === undefined) return '—';
      if (ms < 1000) return t('time.ms', { n: ms });
      if (ms < 60_000) return t('time.seconds', { n: (ms / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) });
      return t('time.minutes', { m: Math.floor(ms / 60_000), s: Math.round((ms % 60_000) / 1000) });
    },
  };
}
