// Tông màu cho trạng thái job/agent. Chữ hiển thị lấy từ từ điển (i18n).
export const JOB_STATUS = {
  queued: { tone: 'blue' },
  sent: { tone: 'blue' },
  running: { tone: 'blue', live: true },
  ok: { tone: 'green' },
  fail: { tone: 'red' },
  needs_human: { tone: 'amber' },
  expired: { tone: 'gray' },
};
export const FINAL_STATUSES = ['ok', 'fail', 'needs_human', 'expired'];
export const ACTIVE_STATUSES = ['queued', 'sent', 'running'];

export function agentStatus(a, t) {
  if (a.revoked) return { key: 'revoked', label: t('agentStatus.revoked'), tone: 'gray' };
  if (!a.online) return { key: 'offline', label: t('agentStatus.offline'), tone: 'gray' };
  if (['draining', 'downloading', 'ready'].includes(a.updateState)) return { key: 'updating', label: t('agentStatus.updating'), tone: 'blue', live: true };
  if (a.activeJobs) return { key: 'busy', label: t('agentStatus.busy', { n: a.activeJobs }), tone: 'amber', live: true };
  return { key: 'idle', label: t('agentStatus.idle'), tone: 'green' };
}

// Trạng thái tự cập nhật agent.
export const UPDATE_STATE = {
  pending: { tone: 'blue' },
  draining: { tone: 'amber', live: true },
  downloading: { tone: 'blue', live: true },
  ready: { tone: 'blue', live: true },
  done: { tone: 'green' },
  failed: { tone: 'red' },
};
export const UPDATE_BUSY = ['draining', 'downloading', 'ready'];

/** So sánh phiên bản x.y.z: âm nếu a < b. Phiên bản lạ/thiếu coi là nhỏ nhất. */
export function cmpVersion(a, b) {
  const p = (v) => (/^\d+\.\d+\.\d+$/.test(v ?? '') ? v.split('.').map(Number) : [-1, -1, -1]);
  const x = p(a);
  const y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
