import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { useI18n } from '../../i18n/index.jsx';

export const inputClass = (invalid) =>
  cx(
    'block h-9 w-full rounded-lg border-0 bg-white px-3 text-sm text-slate-900 shadow-sm ring-1 ring-inset placeholder:text-slate-400',
    'focus:ring-2 focus:ring-inset focus:outline-none dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500',
    'disabled:cursor-not-allowed disabled:opacity-60',
    invalid ? 'ring-rose-400 focus:ring-rose-500 dark:ring-rose-500/70' : 'ring-slate-300 focus:ring-indigo-500 dark:ring-slate-700 dark:focus:ring-indigo-500',
  );

/** Ô có nhãn và dòng lỗi. children(id) để gắn nhãn với ô nhập. */
export function Field({ label, error, hint, className, children }) {
  const id = useId();
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
          {label}
        </label>
      )}
      {children(id, !!error)}
      {error ? (
        <p className="mt-1 text-xs text-rose-600 dark:text-rose-400" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      )}
    </div>
  );
}

export const Input = forwardRef(function Input({ invalid, className, ...props }, ref) {
  return <input ref={ref} className={cx(inputClass(invalid), className)} {...props} />;
});

export function PasswordInput({ invalid, className, ...props }) {
  const [show, setShow] = useState(false);
  const { t } = useI18n();
  return (
    <div className={cx('relative', className)}>
      <input type={show ? 'text' : 'password'} className={cx(inputClass(invalid), 'pr-9')} autoComplete="new-password" {...props} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        aria-label={t(show ? 'common.hidePassword' : 'common.showPassword')}
        title={t(show ? 'common.hidePassword' : 'common.showPassword')}
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

export function Select({ invalid, className, children, ...props }) {
  return (
    <select className={cx(inputClass(invalid), 'pr-8', className)} {...props}>
      {children}
    </select>
  );
}

export function Checkbox({ label, className, ...props }) {
  return (
    <label className={cx('inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 select-none dark:text-slate-300', className)}>
      <input
        type="checkbox"
        className="size-4 cursor-pointer rounded border-slate-300 accent-indigo-600 dark:border-slate-600"
        {...props}
      />
      {label}
    </label>
  );
}
