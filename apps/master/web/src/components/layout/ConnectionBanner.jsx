import { WifiOff } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';

export function ConnectionBanner({ error }) {
  const { t } = useI18n();
  if (!error) return null;
  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300" role="alert">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      <span>{t('banner.lost', { error })}</span>
    </div>
  );
}
