import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../api.js';
import { Button, Field, Input, Modal } from '../components/ui/index.js';
import { useI18n } from '../i18n/index.jsx';

export function CopyButton({ text }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      icon={done ? Check : Copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* trình duyệt chặn clipboard: người dùng tự bôi đen */
        }
      }}
    >
      {t(done ? 'common.copied' : 'common.copy')}
    </Button>
  );
}

function CommandBox({ label, command }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{label}</p>
        <CopyButton text={command} />
      </div>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 px-3 py-2.5 font-mono text-xs leading-relaxed text-slate-100 select-all dark:bg-black/40">{command}</pre>
    </div>
  );
}

/**
 * Thêm agent: quản trị viên đặt tên agent trên Master rồi bấm Tạo mã.
 * Mã enroll dùng một lần (15 phút) gắn sẵn tên; máy khách chỉ nhập mã, không hỏi tên.
 */
export function EnrollDialog({ open, onClose }) {
  const { t, fmt, errMsg } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setData(null);
    setError(null);
    setName('');
    setBusy(false);
  }, [open]);

  const n = name.trim();

  async function create(e) {
    e.preventDefault();
    if (!n || busy) return;
    setBusy(true);
    setError(null);
    try {
      setData(await api('/api/enroll-tokens', { method: 'POST', body: { name: n, ttlMin: 15 } }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const enrollCmd = data ? `npm run agent -- enroll --master ${location.origin} --token ${data.token}` : '';

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={t('enroll.title')}
      description={t('enroll.desc')}
      footer={
        data ? (
          <Button onClick={onClose}>{t('common.close')}</Button>
        ) : (
          <>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="primary" type="submit" form="enroll-form" disabled={!n || busy}>
              {t('enroll.create')}
            </Button>
          </>
        )
      }
    >
      {!data ? (
        // Bước 1: đặt tên agent trên Master.
        <form id="enroll-form" onSubmit={create} className="space-y-3">
          <Field label={t('enroll.name')} hint={t('enroll.nameHint')} error={error ? errMsg(error) : null}>
            {(id, invalid) => (
              <Input
                id={id}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('enroll.namePh')}
                maxLength={64}
                invalid={invalid}
                data-autofocus
              />
            )}
          </Field>
        </form>
      ) : (
        // Bước 2: mã enroll đã gắn tên; máy khách chỉ cần mã này.
        <div className="space-y-5">
          <p className="text-sm text-slate-700 dark:text-slate-300">{t('enroll.forName', { name: data.name })}</p>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{t('enroll.code')}</p>
              <CopyButton text={data.token} />
            </div>
            <pre
              data-testid="enroll-code"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 font-mono text-base font-semibold break-all whitespace-pre-wrap text-slate-900 select-all dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
            >
              {data.token}
            </pre>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{t('enroll.expires', { time: fmt.time(data.expiresAt) })}</p>
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-slate-900 dark:text-slate-100">{t('enroll.zipTitle')}</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-300">
              <li>{t('enroll.zip1')}</li>
              <li>{t('enroll.zip2')}</li>
              <li>{t('enroll.zip3')}</li>
              <li>{t('enroll.zip4', { name: data.name })}</li>
            </ol>
          </div>

          {/* Cách cũ (chạy từ thư mục dự án bằng npm): thu gọn mặc định. */}
          <details className="rounded-lg border border-slate-200 dark:border-white/10">
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-slate-700 select-none dark:text-slate-300">
              {t('enroll.other')}
            </summary>
            <div className="space-y-4 border-t border-slate-200 p-3 dark:border-white/10">
              <CommandBox label={t('enroll.step1')} command={enrollCmd} />
              <CommandBox label={t('enroll.step2')} command="npm run agent -- run" />
            </div>
          </details>
        </div>
      )}
    </Modal>
  );
}
