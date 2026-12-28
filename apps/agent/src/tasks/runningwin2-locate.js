import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const LAUNCHER_NAME = 'AppLauncher.exe';
const UNINSTALL_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

export function parseInstallLocations(out) {
  return [...String(out ?? '').matchAll(/^\s*InstallLocation\s+REG_(?:EXPAND_)?SZ[ \t]+(\S.*?)[ \t]*\r?$/gim)].map((m) => m[1]);
}

export function realProbe() {
  const isFile = (p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };
  return {
    isRunningWin2(launcher) {
      if (!isFile(launcher)) return false;
      const dir = path.dirname(launcher);
      if (fs.existsSync(path.join(dir, 'App', 'ProgramRunningWin2'))) return true;
      try {
        return /RunningWin2\.exe/i.test(fs.readFileSync(path.join(dir, 'Data', 'AppLauncher.xml'), 'utf8'));
      } catch {
        return false;
      }
    },
    async registry() {
      const outs = await Promise.all(
        UNINSTALL_KEYS.map(
          (k) => new Promise((resolve) => execFile('reg.exe', ['query', k, '/s', '/v', 'InstallLocation'], { windowsHide: true, timeout: 10_000, maxBuffer: 4 << 20 }, (_e, stdout) => resolve(String(stdout ?? '')))),
        ),
      );
      return outs.flatMap(parseInstallLocations);
    },
    driveExists: (d) => fs.existsSync(d),
  };
}

export async function locateRunningwin2({ env = process.env, platform = process.platform, probe = realProbe() } = {}) {
  const none = (error) => ({ path: null, source: null, error });
  if (platform !== 'win32') return none('RunningWin2 chỉ chạy trên Windows');
  const configured = String(env.OPSHUB_RUNNINGWIN2_EXE ?? '').trim();
  if (configured) {
    if (path.win32.basename(configured).toLowerCase() === LAUNCHER_NAME.toLowerCase() && probe.isRunningWin2(configured)) return { path: configured, source: 'config' };
    return none(`Đường dẫn RunningWin2 trong cấu hình không đúng: ${configured} (runningwin2Exe trong agent.config.json phải trỏ tới ${LAUNCHER_NAME} của RunningWin2)`);
  }
  for (const dir of await probe.registry()) {
    const p = path.win32.join(dir, LAUNCHER_NAME);
    if (probe.isRunningWin2(p)) return { path: p, source: 'registry' };
  }
  for (let c = 67; c <= 90; c++) {
    const drive = `${String.fromCharCode(c)}:\\`;
    if (!probe.driveExists(drive)) continue;
    const p = path.win32.join(drive, 'RunningWin2', LAUNCHER_NAME);
    if (probe.isRunningWin2(p)) return { path: p, source: 'folder' };
  }
  return none('Không tìm thấy RunningWin2 trên máy này (đã tìm: Registry, thư mục RunningWin2 trên các ổ đĩa). Cài RunningWin2 hoặc thêm runningwin2Exe vào agent.config.json.');
}
