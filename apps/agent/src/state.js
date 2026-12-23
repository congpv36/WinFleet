import fs from 'node:fs';
import path from 'node:path';

const KEEP = 500;

/**
 * Trạng thái bền của agent (file JSON, ghi nguyên tử qua file tạm + rename):
 *  - done:   kết quả các job đã chạy, để job gửi lại không bị chạy lần hai (idempotent)
 *  - outbox: các kết quả chưa được Master xác nhận; gửi lại sau khi nối lại mạng (store-and-forward)
 */
export function openState(dir) {
  const file = path.join(dir, 'state.json');
  let s = { done: {}, order: [], outbox: [] };
  try {
    s = { ...s, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    /* lần chạy đầu hoặc file hỏng: bắt đầu trống */
  }

  function save() {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, file);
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
  };
}
