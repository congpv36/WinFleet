import fs from 'node:fs';
import path from 'node:path';

/** pid còn sống không (process.kill(pid, 0) chỉ kiểm, không gửi tín hiệu thật). */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM'; // có tiến trình nhưng không có quyền: coi như còn sống
  }
}

/**
 * Khóa một thư mục danh tính: hai agent cùng danh tính sẽ đá nhau khỏi Master liên tục (mã 4005).
 * Trả { ok: true, release } nếu lấy được khóa; { ok: false, pid } nếu một agent khác đang chạy.
 * File khóa của tiến trình đã chết (tắt ngang, mất điện) được dọn tự động.
 */
export function acquireLock(dir, pid = process.pid) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'agent.lock');
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, String(pid), { flag: 'wx' });
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try {
          if (fs.readFileSync(file, 'utf8').trim() === String(pid)) fs.unlinkSync(file);
        } catch {
          /* đã bị xóa */
        }
      };
      process.once('exit', release);
      return { ok: true, release };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const other = Number.parseInt(fs.readFileSync(file, 'utf8'), 10);
      if (other !== pid && alive(other)) return { ok: false, pid: other };
      fs.rmSync(file, { force: true }); // khóa cũ của tiến trình đã chết
    }
  }
  return { ok: false, pid: null };
}
