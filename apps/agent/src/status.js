// Dòng trạng thái tóm tắt của agent, hiện trên thanh tiêu đề cửa sổ (Run-Agent.bat hoặc terminal).
// Hàm định dạng thuần, không phụ thuộc trạng thái agent, để test được.
import { CLOSE } from '@opshub/shared';

const RESULT = { ok: 'xong', fail: 'lỗi', needs_human: 'cần người' };
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (ts) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function connText(s) {
  if (s.conn === 'connected') return 'Đã nối Master';
  if (s.closeCode === CLOSE.REVOKED) return 'BỊ THU HỒI: cần đăng ký lại';
  if (s.closeCode === CLOSE.AUTH_FAILED) return 'Master không nhận danh tính';
  if (s.closeCode === CLOSE.REPLACED) return 'Trùng danh tính với máy khác';
  if (s.conn === 'reconnecting') return `Mất kết nối, đang nối lại${s.attempt > 1 ? ` (lần ${s.attempt})` : ''}`;
  return 'Đang nối Master...';
}

function workText(s) {
  const n = s.running.length;
  if (s.update) {
    const v = s.update.version;
    if (s.update.state === 'downloading') return `Đang tải bản ${v}`;
    if (s.update.state === 'ready') return `Khởi động lại sang bản ${v}`;
    return `Cập nhật lên ${v}: ${n ? `chờ ${n} việc xong` : 'chuẩn bị'}`;
  }
  if (!n) return 'Rảnh';
  return `Đang chạy ${n} việc: ${s.running.join(', ')}${s.queued ? ` (+${s.queued} chờ)` : ''}`;
}

/**
 * Trạng thái -> một dòng. s = { name, version, conn: 'connecting'|'connected'|'reconnecting', attempt, closeCode,
 * running: [loại việc], queued, update: {version, state}|null, lastJob: {type, status, at}|null,
 * health: {errors, warns}|null }.
 */
export function formatStatus(s) {
  const parts = ['WinFleet Agent'];
  if (s.name) parts.push(s.name);
  parts.push(connText(s), workText(s));
  // Tự kiểm sức khỏe máy có vấn đề: nhắc ngay trên tiêu đề (chi tiết xem trên trang Agent của Master).
  if (s.health?.errors) parts.push(`⚠ Máy có ${s.health.errors} lỗi`);
  else if (s.health?.warns) parts.push(`⚠ ${s.health.warns} cảnh báo`);
  if (s.lastJob) parts.push(`Việc cuối: ${s.lastJob.type} ${RESULT[s.lastJob.status] ?? s.lastJob.status} lúc ${hhmm(s.lastJob.at)}`);
  if (s.version) parts.push(`v${s.version}`);
  return parts.join(' | ');
}

/** Đặt tiêu đề cửa sổ console. Lỗi (không có console) thì bỏ qua. */
export function setWindowTitle(text) {
  try {
    process.title = text;
  } catch {
    /* không có cửa sổ */
  }
}
