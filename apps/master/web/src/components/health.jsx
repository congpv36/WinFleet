// Sức khỏe máy agent: kết quả agent tự kiểm (từ bản 0.4.0) + tình trạng kết nối Master thấy được.
import { useState } from 'react';
import { AlertTriangle, CircleCheck, CircleX } from 'lucide-react';
import { Badge, Modal } from './ui/index.js';
import { useI18n } from '../i18n/index.jsx';

/** Mất kết nối quá lâu chừng này thì coi là cần kiểm tra (khớp cảnh báo nhật ký của Master). */
export const OFFLINE_LONG_MS = 30 * 60_000;

/**
 * Các vấn đề của một agent: { errors: [...], warns: [...] }, mỗi mục { id, value, msg }.
 * Gồm mục agent tự kiểm không đạt, "chưa từng kết nối" và "mất kết nối lâu". Agent đã thu hồi: không có.
 */
export function agentIssues(a, serverTime = Date.now()) {
  const out = { errors: [], warns: [] };
  if (!a || a.revoked) return out;
  if (!a.lastSeen) out.warns.push({ id: 'never' });
  else if (!a.online && serverTime - a.lastSeen > OFFLINE_LONG_MS) out.warns.push({ id: 'offline', value: a.lastSeen });
  for (const c of a.health?.checks ?? []) {
    if (c.level === 'error') out.errors.push(c);
    else if (c.level === 'warn') out.warns.push(c);
  }
  return out;
}

/** Agent cần người kiểm tra (có lỗi hoặc cảnh báo). */
export const needsCheck = (a, serverTime) => {
  const i = agentIssues(a, serverTime);
  return i.errors.length + i.warns.length > 0;
};

/** Một dòng vấn đề: tên mục, giá trị, cách xử lý. */
function IssueRow({ item, level, serverTime }) {
  const { t, fmt } = useI18n();
  const Icon = level === 'error' ? CircleX : level === 'warn' ? AlertTriangle : CircleCheck;
  const color = level === 'error' ? 'text-rose-600 dark:text-rose-400' : level === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400';
  let label = t(`health.check.${item.id}`);
  let value = item.value;
  let msg = item.msg;
  if (item.id === 'never') {
    label = t('health.neverConnected');
    value = null;
    msg = t('health.neverConnectedMsg');
  } else if (item.id === 'offline') {
    label = t('health.offlineLong');
    value = fmt.ago(item.value, serverTime);
    msg = t('health.offlineLongMsg');
  }
  return (
    <li className="flex gap-3 py-2.5">
      <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {label}
          {value && <span className="ml-2 font-normal text-slate-500 dark:text-slate-400">{value}</span>}
        </p>
        {msg && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{msg}</p>}
      </div>
    </li>
  );
}

/** Hộp thoại chi tiết sức khỏe máy của một agent. */
export function HealthDialog({ agent, serverTime, onClose }) {
  const { t, fmt } = useI18n();
  if (!agent) return null;
  const issues = agentIssues(agent, serverTime);
  const okChecks = (agent.health?.checks ?? []).filter((c) => c.level === 'ok');
  const crash = agent.lastCrash;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t('health.title', { name: agent.name })}
      description={agent.health?.at ? t('health.checkedAt', { ago: fmt.ago(agent.health.at, serverTime) }) : t('health.none')}
    >
      {!agent.online && agent.health && <p className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">{t('health.stale')}</p>}
      {issues.errors.length + issues.warns.length === 0 && agent.health && (
        <p className="mb-2 text-sm text-emerald-700 dark:text-emerald-400">{t('health.allOk')}</p>
      )}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {issues.errors.map((c) => (
          <IssueRow key={c.id} item={c} level="error" serverTime={serverTime} />
        ))}
        {issues.warns.map((c) => (
          <IssueRow key={c.id} item={c} level="warn" serverTime={serverTime} />
        ))}
        {okChecks.map((c) => (
          <IssueRow key={c.id} item={c} level="ok" serverTime={serverTime} />
        ))}
      </ul>
      {crash && (
        <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          <p className="font-medium text-slate-700 dark:text-slate-300">
            {t('health.lastCrash', { time: fmt.dateTime(crash.at), version: crash.version || '?' })}
          </p>
          <p className="mt-0.5 wrap-break-word">{crash.message || '—'}</p>
          {crash.where && <p className="mt-0.5 font-mono text-[11px] break-all text-slate-400">{crash.where}</p>}
        </div>
      )}
    </Modal>
  );
}

/** Nhãn "N lỗi" (đỏ) / "N cảnh báo" (vàng); bấm để xem chi tiết. Không có vấn đề: không hiện. */
export function HealthBadge({ agent, serverTime, onOpen }) {
  const { t } = useI18n();
  const i = agentIssues(agent, serverTime);
  if (!i.errors.length && !i.warns.length) return null;
  const error = i.errors.length > 0;
  const titleText = [...i.errors, ...i.warns]
    .map((c) => (c.id === 'never' ? t('health.neverConnected') : c.id === 'offline' ? t('health.offlineLong') : t(`health.check.${c.id}`)))
    .join(', ');
  return (
    <button type="button" onClick={() => onOpen(agent)} title={titleText} className="mt-1 block rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500">
      <Badge tone={error ? 'red' : 'amber'}>
        {error ? t('health.badgeErrors', { n: i.errors.length }) : t('health.badgeWarns', { n: i.warns.length })}
      </Badge>
    </button>
  );
}

/** Trạng thái hộp thoại dùng chung cho trang có nhãn sức khỏe. */
export function useHealthDialog() {
  const [agentId, setAgentId] = useState(null);
  return { agentId, open: (a) => setAgentId(a.id), close: () => setAgentId(null) };
}
