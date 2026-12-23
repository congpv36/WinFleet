// Thông báo nổi góc dưới phải, tự ẩn sau vài giây. Có thể kèm một nút hành động.
import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { useI18n } from '../../i18n/index.jsx';

const ToastCtx = createContext(null);
const ICON = { success: CheckCircle2, error: XCircle, info: Info };
const ICON_TONE = { success: 'text-emerald-500', error: 'text-rose-500', info: 'text-indigo-500' };

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const { t: tr } = useI18n();
  const seq = useRef(0);
  const dismiss = useCallback((id) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (kind, title, opts = {}) => {
      const id = ++seq.current;
      setItems((l) => [...l.slice(-3), { id, kind, title, ...opts }]);
      setTimeout(() => dismiss(id), opts.duration ?? (kind === 'error' ? 7000 : 4500));
    },
    [dismiss],
  );
  const api = useMemo(
    () => ({
      success: (t, o) => push('success', t, o),
      error: (t, o) => push('error', t, o),
      info: (t, o) => push('info', t, o),
    }),
    [push],
  );
  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-full max-w-sm flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => {
          const Icon = ICON[t.kind];
          return (
            <div
              key={t.id}
              className="pointer-events-auto flex animate-toast-in items-start gap-3 rounded-xl bg-white p-4 shadow-lg ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
            >
              <Icon className={cx('mt-0.5 size-5 shrink-0', ICON_TONE[t.kind])} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{t.title}</p>
                {t.description && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.description}</p>}
                {t.action && (
                  <button
                    type="button"
                    className="mt-2 text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                    onClick={() => {
                      t.action.onClick();
                      dismiss(t.id);
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
              </div>
              <button type="button" onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" aria-label={tr('common.closeToast')}>
                <X className="size-4" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
