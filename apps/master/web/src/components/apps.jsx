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
  const editionName = (path) => path.split(/[\\/]/).pop().replace(/\.exe$/i, '');
  return (
    <div className="mt-1 space-y-0.5">
      {[p, ...(p.others ?? [])].map((c) => (
        <p
          key={c.path}
          className="max-w-xs truncate font-mono text-[11px] text-slate-500 dark:text-slate-400"
          title={`${c.path}\n${t('playwin.foundVia', { source: t(`playwin.source.${c.source}`) })}`}
        >
          {t('playwin.found', { name: editionName(c.path), version: c.version || '?' })} · {c.path}
        </p>
      ))}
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
