// Huy hiệu trạng thái job và agent dùng chung giữa các trang.
import { Badge } from './ui/index.js';
import { JOB_STATUS, agentStatus } from '../lib/labels.js';
import { useI18n } from '../i18n/index.jsx';

export function JobStatusBadge({ status }) {
  const { t } = useI18n();
  const s = JOB_STATUS[status] ?? { tone: 'gray' };
  return (
    <Badge tone={s.tone} dot live={s.live}>
      {JOB_STATUS[status] ? t(`jobStatus.${status}`) : status}
    </Badge>
  );
}

export function AgentStatusBadge({ agent }) {
  const { t } = useI18n();
  const s = agentStatus(agent, t);
  return (
    <Badge tone={s.tone} dot live={s.live}>
      {s.label}
    </Badge>
  );
}
