// Hộp thoại, ngăn kéo bên phải và hộp xác nhận. Esc để đóng, khóa cuộn nền, focus vào hộp khi mở.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { cx } from '../../lib/cx.js';
import { Button } from './Button.jsx';
import { useI18n } from '../../i18n/index.jsx';

function useOverlay(open, onClose) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('overflow-hidden');
    const f = ref.current?.querySelector('[data-autofocus]') ?? ref.current;
    f?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('overflow-hidden');
      prev?.focus?.();
    };
  }, [open, onClose]);
  return ref;
}

const Backdrop = ({ onClick }) => (
  <div className="fixed inset-0 animate-fade-in bg-slate-900/50 backdrop-blur-[2px] dark:bg-black/60" onClick={onClick} aria-hidden />
);

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }) {
  const ref = useOverlay(open, onClose);
  const { t } = useI18n();
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <Backdrop onClick={onClose} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'relative w-full animate-toast-in rounded-xl bg-white shadow-xl ring-1 ring-slate-200 outline-none dark:bg-slate-900 dark:ring-slate-800',
          size === 'lg' ? 'max-w-2xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">{title}</h2>
            {description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" icon={X} onClick={onClose} aria-label={t('common.close')} />
        </div>
        <div className="px-6 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 rounded-b-xl bg-slate-50 px-6 py-3 dark:bg-slate-950/40">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, title, subtitle, children }) {
  const ref = useOverlay(open, onClose);
  const { t } = useI18n();
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <Backdrop onClick={onClose} />
      <aside
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute inset-y-0 right-0 flex w-full max-w-xl animate-slide-in flex-col bg-white shadow-2xl outline-none dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="icon" icon={X} onClick={onClose} aria-label={t('common.close')} />
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </aside>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel, danger, loading, onConfirm, onCancel }) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          {/* Hộp nguy hiểm: focus sẵn ở Hủy để lỡ bấm Enter không thực hiện thao tác không hoàn tác được. */}
          <Button onClick={onCancel} data-autofocus={danger ? true : undefined}>
            {t('common.cancel')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm} data-autofocus={danger ? undefined : true}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        {danger && (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400">
            <AlertTriangle className="size-4" aria-hidden />
          </div>
        )}
        <div className="text-sm text-slate-600 dark:text-slate-300">{message}</div>
      </div>
    </Modal>
  );
}
