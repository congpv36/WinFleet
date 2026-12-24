import { Badge } from './ui/index.js';
import { useI18n } from '../i18n/index.jsx';

export const hasPlaywinInfo = (a) => !!a?.playwin && a.capabilities?.includes('app.playwin.login');
export const playwinMissing = (a) => hasPlaywinInfo(a) && !a.playwin.path;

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

export const hasBrowserInfo = (a) => !!a?.browser && a.capabilities?.includes('web.viva88.credit');
export const browserMissing = (a) => hasBrowserInfo(a) && !a.browser.channel;

export function BrowserInfo({ agent }) {
  const { t } = useI18n();
  if (!hasBrowserInfo(agent)) return null;
  const b = agent.browser;
  if (!b.channel) {
    return (
      <div className="mt-1" title={b.error || ''}>
        <Badge tone="amber">{t('browser.missing')}</Badge>
      </div>
    );
  }
  const name = (c) => t(`browser.name.${c}`);
  const others = (b.others ?? []).map((o) => `${name(o.channel)} ${o.version || ''}`.trim());
  const title = [b.path, b.source === 'config' ? t('browser.fromConfig') : '', others.length ? t('browser.alsoHas', { list: others.join(', ') }) : '']
    .filter(Boolean)
    .join('\n');
  return (
    <p className="max-w-xs truncate font-mono text-[11px] text-slate-500 dark:text-slate-400" title={title}>
      {t('browser.found', { name: name(b.channel), version: b.version || '' }).trim()}
    </p>
  );
}
