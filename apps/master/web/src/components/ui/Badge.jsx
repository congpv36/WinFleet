import { cx } from '../../lib/cx.js';

const TONE = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20',
  blue: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20',
  gray: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-400 dark:ring-slate-500/20',
};
const DOT = { green: 'bg-emerald-500', red: 'bg-rose-500', amber: 'bg-amber-500', blue: 'bg-indigo-500', gray: 'bg-slate-400' };

/** Huy hiệu trạng thái. dot: chấm màu phía trước; live: chấm nhấp nháy (đang chạy). */
export function Badge({ tone = 'gray', dot, live, className, children }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset', TONE[tone], className)}>
      {(dot || live) && (
        <span className="relative flex size-1.5">
          {live && <span className={cx('absolute inline-flex size-full animate-ping rounded-full opacity-75', DOT[tone])} />}
          <span className={cx('relative inline-flex size-1.5 rounded-full', DOT[tone])} />
        </span>
      )}
      {children}
    </span>
  );
}

export function Tag({ children, className }) {
  return (
    <span className={cx('inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400', className)}>
      {children}
    </span>
  );
}
