import fs from 'node:fs';
import path from 'node:path';

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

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
        }
      };
      process.once('exit', release);
      return { ok: true, release };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const other = Number.parseInt(fs.readFileSync(file, 'utf8'), 10);
      if (other !== pid && alive(other)) return { ok: false, pid: other };
      fs.rmSync(file, { force: true });
    }
  }
  return { ok: false, pid: null };
}
