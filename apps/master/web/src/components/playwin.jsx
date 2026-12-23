import { Badge } from './ui/index.js';
import { useI18n } from '../i18n/index.jsx';

/** Agent có báo kết quả tự tìm PlayWin không (agent cũ hoặc không có tác vụ PlayWin thì không). */
export const hasPlaywinInfo = (a) => !!a?.playwin && a.capabilities?.includes('app.playwin.login');
/** Agent đã báo là không thấy PlayWin. */
export const playwinMissing = (a) => hasPlaywinInfo(a) && !a.playwin.path;

/** Dòng nhỏ dưới tên máy: PlayWin tìm thấy ở đâu, có nhiều bản không, hoặc không thấy. */
export function PlaywinInfo({ agent }) {
  const { t } = useI18n();
  if (!hasPlaywinInfo(agent)) return null;
  const p = agent.playwin;
  if (!p.path) {
    return (
      <div className="mt-1" title={p.error || ''}>
        <Badge tone="amber">{t('playwin.missing')}</Badge>
      </div>
    );
  }
  const src = (s) => t(`playwin.source.${s}`);
  const others = p.others ?? [];
  return (
    <div className="mt-1 space-y-1">
      <p className="max-w-xs truncate font-mono text-[11px] text-slate-500 dark:text-slate-400" title={t('playwin.foundVia', { source: src(p.source) })}>
        {t('playwin.found', { version: p.version || '?' })} · {p.path}
      </p>
      {others.length > 0 && (
        <span title={[t('playwin.using', { path: p.path }), ...others.map((o) => `${o.path} (${src(o.source)})`)].join('\n')}>
          <Badge tone="amber">{t('playwin.many', { n: others.length + 1 })}</Badge>
        </span>
      )}
    </div>
  );
}
