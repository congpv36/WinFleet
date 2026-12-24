import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MB = 1024 * 1024;
const GB = 1024 * MB;
const DAY = 24 * 3600_000;

export const LIMITS = {
  clockWarnMs: 60_000,
  clockErrorMs: 10 * 60_000,
  diskWarnBytes: 2 * GB,
  diskErrorBytes: 300 * MB,
  memWarnBytes: 500 * MB,
  memErrorBytes: 200 * MB,
  recentMs: DAY,
};

export const HEALTH_IDS = ['clock', 'disk', 'write', 'state', 'session', 'memory', 'os', 'playwin', 'browser', 'crash'];

const fmtBytes = (n) => (n >= GB ? `${(n / GB).toFixed(1)} GB` : `${Math.round(n / MB)} MB`);
const fmtSkew = (ms) => {
  const s = Math.round(Math.abs(ms) / 1000);
  if (s === 0) return 'khớp giờ Master';
  const txt = s >= 3600 ? `${(s / 3600).toFixed(1)} giờ` : s >= 60 ? `${Math.round(s / 60)} phút` : `${s} giây`;
  return `${ms >= 0 ? 'chậm' : 'nhanh'} ${txt}`;
};
const hhmm = (ts) => new Date(ts).toLocaleString('vi-VN', { hour12: false });

function run(file, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: timeoutMs }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}
const csvRow = (line) => [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

export const realHealthProbe = {
  platform: process.platform,
  release: () => os.release(),
  freeMem: () => os.freemem(),
  freeDisk(dir) {
    try {
      const s = fs.statfsSync(dir);
      return Number(s.bavail) * Number(s.bsize);
    } catch {
      return null;
    }
  },
  tryWrite(dir) {
    const f = path.join(dir, `.kiem-tra-ghi-${process.pid}.tmp`);
    try {
      fs.writeFileSync(f, 'ok');
      fs.rmSync(f, { force: true });
      return null;
    } catch (e) {
      return e?.code ?? e?.message ?? String(e);
    }
  },
  async session() {
    const tl = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe');
    const [me, logon] = await Promise.all([
      run(tl, ['/FO', 'CSV', '/NH', '/FI', `PID eq ${process.pid}`], 5000),
      run(tl, ['/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq LogonUI.exe'], 5000),
    ]);
    const row = me ? csvRow(me.split(/\r?\n/).find((l) => l.includes(`"${process.pid}"`)) ?? '') : [];
    const id = row.length >= 4 ? Number(row[3]) : null;
    if (!Number.isInteger(id)) return { name: process.env.SESSIONNAME ?? null, id: null, locked: null };
    const lockedIn = (logon ?? '')
      .split(/\r?\n/)
      .map(csvRow)
      .filter((r) => r.length >= 4)
      .map((r) => Number(r[3]));
    return { name: row[2] || process.env.SESSIONNAME || null, id, locked: logon == null ? null : lockedIn.includes(id) };
  },
};

const check = (id, level, value, msg) => ({ id, level, value: value == null ? null : String(value), msg });

function clockCheck(offsetMs) {
  if (!Number.isFinite(offsetMs)) return null;
  const a = Math.abs(offsetMs);
  if (a > LIMITS.clockErrorMs)
    return check('clock', 'error', fmtSkew(offsetMs), 'Đồng hồ máy lệch nhiều so với Master. Agent vẫn tính hạn job theo giờ Master, nhưng hãy chỉnh giờ Windows (Settings > Time > Sync now).');
  if (a > LIMITS.clockWarnMs) return check('clock', 'warn', fmtSkew(offsetMs), 'Đồng hồ máy lệch so với Master. Nên bật tự đồng bộ giờ trên Windows.');
  return check('clock', 'ok', fmtSkew(offsetMs), '');
}

function diskCheck(free) {
  if (free == null) return check('disk', 'warn', null, 'Không đọc được dung lượng ổ đĩa.');
  if (free < LIMITS.diskErrorBytes) return check('disk', 'error', fmtBytes(free), 'Ổ đĩa sắp đầy: agent không ghi được kết quả, PlayWin/trình duyệt dễ lỗi. Dọn bớt file trên ổ này.');
  if (free < LIMITS.diskWarnBytes) return check('disk', 'warn', fmtBytes(free), 'Ổ đĩa còn ít chỗ trống. Nên dọn bớt.');
  return check('disk', 'ok', fmtBytes(free), '');
}

function writeCheck(dirs, probe, saveError) {
  for (const d of dirs) {
    const err = probe.tryWrite(d);
    if (err) return check('write', 'error', err, `Agent không ghi được vào ${d}. Kiểm tra quyền thư mục, phần mềm diệt virus, hoặc ổ đĩa đầy.`);
  }
  if (saveError) return check('write', 'error', saveError.error, 'Lần ghi kết quả gần nhất bị lỗi (ổ đầy hoặc bị chặn quyền). Kết quả vẫn gửi Master nhưng sẽ mất nếu agent tắt trước khi Master nhận.');
  return check('write', 'ok', null, '');
}

function stateCheck(corrupt, now) {
  if (corrupt && now - corrupt.at < LIMITS.recentMs)
    return check('state', 'error', corrupt.file, `File trạng thái state.json bị hỏng (${corrupt.error}), đã đổi tên thành ${corrupt.file} và bắt đầu lại trống. Job cũ có thể bị chạy lại nếu Master gửi lại; báo quản trị xem file đã giữ.`);
  return check('state', 'ok', null, '');
}

function sessionCheck(s) {
  if (!s) return null;
  if (s.id === 0) return check('session', 'error', s.name ?? 'Services', 'Agent đang chạy trong phiên dịch vụ, không có màn hình: không mở được PlayWin/trình duyệt. Chạy Run-Agent.bat trong phiên đã đăng nhập.');
  if (s.locked) return check('session', 'warn', s.name, 'Màn hình máy đang khóa. Nếu việc PlayWin/trình duyệt lỗi, hãy đăng nhập lại máy rồi để agent chạy.');
  return check('session', 'ok', s.name, '');
}

function memoryCheck(free) {
  if (!Number.isFinite(free)) return null;
  if (free < LIMITS.memErrorBytes) return check('memory', 'error', fmtBytes(free), 'RAM gần hết: PlayWin/trình duyệt dễ treo. Tắt bớt chương trình hoặc khởi động lại máy.');
  if (free < LIMITS.memWarnBytes) return check('memory', 'warn', fmtBytes(free), 'RAM trống còn ít. Nên tắt bớt chương trình.');
  return check('memory', 'ok', fmtBytes(free), '');
}

function osCheck(platform, release) {
  if (platform !== 'win32') return check('os', 'ok', `${platform} ${release}`, '');
  const major = Number(String(release).split('.')[0]);
  if (major < 10) return check('os', 'warn', `Windows ${release}`, 'Windows cũ (trước Windows 10 / Server 2016): agent chưa được thử trên bản này.');
  return check('os', 'ok', `Windows ${release}`, '');
}

function appChecks(apps, capabilities) {
  const out = [];
  if (capabilities.includes('app.playwin.login') && apps?.playwin) {
    const p = apps.playwin;
    out.push(p.path ? check('playwin', 'ok', p.version ? `PlayWin ${p.version}` : p.path, '') : check('playwin', 'warn', null, p.error || 'Không tìm thấy PlayWin trên máy.'));
  }
  if (capabilities.includes('web.viva88.credit') && apps?.browser) {
    const b = apps.browser;
    out.push(b.channel ? check('browser', 'ok', `${b.channel} ${b.version ?? ''}`.trim(), '') : check('browser', 'warn', null, b.error || 'Máy không có trình duyệt dùng được.'));
  }
  return out;
}

function crashCheck(crash, now) {
  if (crash && Number.isFinite(crash.at) && now - crash.at < LIMITS.recentMs) {
    return check('crash', 'warn', hhmm(crash.at), `Agent sập lúc ${hhmm(crash.at)} (bản ${crash.version ?? '?'}): ${crash.message ?? 'không rõ lý do'}. Đã tự chạy lại; lặp lại nhiều lần thì báo quản trị.`);
  }
  return check('crash', 'ok', null, '');
}

export async function checkHealth({
  dirs = [],
  clockOffsetMs = null,
  apps = null,
  capabilities = [],
  stateHealth = {},
  crash = null,
  now = Date.now(),
  probe = realHealthProbe,
} = {}) {
  const session = probe.platform === 'win32' ? await probe.session().catch(() => null) : null;
  const checks = [
    clockCheck(clockOffsetMs),
    diskCheck(dirs.length ? probe.freeDisk(dirs[0]) : null),
    writeCheck(dirs, probe, stateHealth.saveError),
    stateCheck(stateHealth.corrupt, now),
    sessionCheck(session),
    memoryCheck(probe.freeMem()),
    osCheck(probe.platform, probe.release()),
    ...appChecks(apps, capabilities),
    crashCheck(crash, now),
  ].filter(Boolean);
  return { at: now, checks };
}

export async function preflight({ dir, needsDesktop = false, probe = realHealthProbe } = {}) {
  const bad = [];
  const free = probe.freeDisk(dir);
  if (free != null && free < LIMITS.diskErrorBytes) bad.push(diskCheck(free));
  const err = probe.tryWrite(dir);
  if (err) bad.push(writeCheck([dir], probe, null));
  if (needsDesktop && probe.platform === 'win32') {
    const s = await probe.session().catch(() => null);
    if (s?.id === 0) bad.push(sessionCheck(s));
  }
  return bad;
}

export const healthKey = (h) => (h?.checks ?? []).map((c) => `${c.id}:${c.level}`).join(',');
export const healthCounts = (h) => ({
  errors: (h?.checks ?? []).filter((c) => c.level === 'error').length,
  warns: (h?.checks ?? []).filter((c) => c.level === 'warn').length,
});
