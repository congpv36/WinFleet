import { Field, Input, Select } from './ui/index.js';
import { useI18n } from '../i18n/index.jsx';
import { cx } from '../lib/cx.js';
import { WEEKDAYS } from '../lib/schedule.js';

export function ScheduleFields({ value, errors, onChange, clock, zone }) {
  const { t } = useI18n();
  const set = (patch) => onChange({ ...value, ...patch });
  const err = (k) => errors?.[k] && t(errors[k]);
  return (
    <div className="space-y-3">
      <Field label={t('schedule.kind')}>
        {(id) => (
          <Select id={id} value={value.kind} onChange={(e) => set({ kind: e.target.value })}>
            {['once', 'daily', 'weekly'].map((k) => (
              <option key={k} value={k}>
                {t(`schedule.kind_${k}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {value.kind === 'weekly' && (
        <div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('schedule.days')}>
            {WEEKDAYS.map((d) => {
              const on = value.days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ days: on ? value.days.filter((x) => x !== d) : [...value.days, d].sort() })}
                  className={cx(
                    'h-8 min-w-9 rounded-lg px-2 text-xs font-medium ring-1 transition',
                    on ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-slate-600 ring-slate-300 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800',
                  )}
                >
                  {t(`schedule.day${d}`)}
                </button>
              );
            })}
          </div>
          {err('days') && (
            <p className="mt-1 text-xs text-rose-600 dark:text-rose-400" role="alert">
              {err('days')}
            </p>
          )}
        </div>
      )}
      {value.kind === 'once' && (
        <Field label={t('schedule.date')} error={err('date')}>
          {(id, invalid) => <Input id={id} invalid={invalid} type="date" min={clock.date} value={value.date} onChange={(e) => set({ date: e.target.value })} />}
        </Field>
      )}
      <Field label={t('schedule.time')} hint={t('schedule.clockNow', { time: clock.time, zone })} error={err('time')}>
        {(id, invalid) => <Input id={id} invalid={invalid} type="time" value={value.time} onChange={(e) => set({ time: e.target.value })} />}
      </Field>
      <Field label={t('schedule.grace')} hint={t('schedule.graceHint')} error={err('graceMin')}>
        {(id, invalid) => <Input id={id} invalid={invalid} type="number" min={1} max={240} value={value.graceMin} onChange={(e) => set({ graceMin: e.target.value })} />}
      </Field>
    </div>
  );
}
