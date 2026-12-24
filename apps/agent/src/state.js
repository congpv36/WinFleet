import fs from 'node:fs';
import path from 'node:path';

const KEEP = 500;

const validShape = (s) =>
  s && typeof s === 'object' && !Array.isArray(s) &&
  (s.done === undefined || (typeof s.done === 'object' && !Array.isArray(s.done) && s.done !== null)) &&
  (s.order === undefined || Array.isArray(s.order)) &&
  (s.outbox === undefined || Array.isArray(s.outbox));

/**
 * Trạng thái bền của agent (file JSON, ghi nguyên tử qua file tạm + rename):
 *  - done:   kết quả các job đã chạy, để job gửi lại không bị chạy lần hai (idempotent)
 *  - outbox: các kết quả chưa được Master xác nhận; gửi lại sau khi nối lại mạng (store-and-forward)
 * File hỏng: đổi tên thành state.corrupt-<thời gian>.json (giữ để điều tra), bắt đầu trống và BÁO (health().corrupt),
 * không im lặng làm lại. Ghi lỗi (ổ đầy...): không làm sập agent, báo qua health().saveError.
 */
export function openState(dir, { log = () => {} } = {}) {
  const file = path.join(dir, 'state.json');
  let s = { done: {}, order: [], outbox: [] };
  let corrupt = null;
  let saveError = null;
  let raw = null;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    /* lần chạy đầu: chưa có file */
  }
  if (raw != null) {
    try {
      const parsed = JSON.parse(raw);
      if (!validShape(parsed)) throw new Error('sai cấu trúc');
      s = { ...s, ...parsed };
    } catch (e) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const bad = path.join(dir, `state.corrupt-${stamp}.json`);
      try {
        fs.renameSync(file, bad);
      } catch {
        /* không đổi tên được: vẫn bắt đầu trống, lần ghi sau sẽ đè */
      }
      corrupt = { at: Date.now(), file: path.basename(bad), error: String(e?.message ?? e).slice(0, 120) };
      log(`File trạng thái ${file} bị hỏng (${corrupt.error}). Đã giữ lại thành ${corrupt.file} và bắt đầu trống.`);
    }
  }

  function save() {
    const tmp = file + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(s));
      fs.renameSync(tmp, file);
      saveError = null;
    } catch (e) {
      if (!saveError) log(`Không ghi được ${file}: ${e?.message ?? e}`);
      saveError = { at: Date.now(), error: String(e?.code ?? e?.message ?? e).slice(0, 60) };
    }
  }

  return {
    getDone: (id) => s.done[id],
    putResult(id, result) {
      s.done[id] = result;
      s.order.push(id);
      if (!s.outbox.includes(id)) s.outbox.push(id);
      while (s.order.length > KEEP) delete s.done[s.order.shift()];
      save();
    },
    ack(id) {
      if (s.outbox.includes(id)) {
        s.outbox = s.outbox.filter((x) => x !== id);
        save();
      }
    },
    pending: () => s.outbox.map((id) => s.done[id]).filter(Boolean),
    /** Tình trạng file trạng thái cho mục kiểm sức khỏe. */
    health: () => ({ corrupt, saveError }),
  };
}
