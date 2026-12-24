// Ghi và báo lý do agent sập. Agent (hoặc bộ giám sát) ghi last-crash.json vào thư mục danh tính;
// lần nối Master kế tiếp agent gửi đi rồi đổi tên thành last-crash.sent.json (giữ để kiểm "sập trong 24 giờ").
import fs from 'node:fs';
import path from 'node:path';

/** Mã thoát khi agent sập vì lỗi không lường trước. KHÔNG thuộc nhóm "không chạy lại" của bộ giám sát (0-3). */
export const EXIT_CRASH = 4;

const PENDING = 'last-crash.json';
const SENT = 'last-crash.sent.json';

/** Lỗi bất kỳ -> { message, where } ngắn gọn (where: dòng đầu của stack). */
export function describeError(err) {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err) ?? String(err));
  const where =
    String(e.stack ?? '')
      .split('\n')
      .slice(1)
      .map((l) => l.trim())
      .find(Boolean) ?? null;
  return { message: String(e.message || e.name || 'Lỗi không rõ').slice(0, 300), where: where ? where.slice(0, 200) : null };
}

/** Ghi lý do sập (đồng bộ: gọi được ngay trước process.exit). Lỗi ghi thì bỏ qua. */
export function writeCrash(dir, info) {
  try {
    fs.writeFileSync(path.join(dir, PENDING), JSON.stringify({ at: Date.now(), ...info }));
    return true;
  } catch {
    return false;
  }
}

function read(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return c && typeof c === 'object' && Number.isFinite(c.at) ? c : null;
  } catch {
    return null;
  }
}

/** Lần sập chưa báo Master (hoặc null). */
export const pendingCrash = (dir) => read(path.join(dir, PENDING));

/** Lần sập gần nhất, đã báo hay chưa (cho mục kiểm "sập trong 24 giờ"). */
export function lastCrash(dir) {
  const a = read(path.join(dir, PENDING));
  const b = read(path.join(dir, SENT));
  if (!a) return b;
  if (!b) return a;
  return a.at >= b.at ? a : b;
}

/** Đã gửi Master: đổi tên để không gửi lại. */
export function markCrashSent(dir) {
  try {
    fs.renameSync(path.join(dir, PENDING), path.join(dir, SENT));
  } catch {
    /* đã đổi hoặc không có */
  }
}
