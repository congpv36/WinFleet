import fs from 'node:fs';
import path from 'node:path';

/**
 * Agent tự tìm trình duyệt để mở trang web nhà cái (Viva88...). Agent không mang trình duyệt riêng:
 * dùng Microsoft Edge hoặc Google Chrome đã cài trên máy, qua "channel" của playwright-core.
 *
 * Thứ tự:
 *   1. config : OPSHUB_BROWSER_CHANNEL (đặt từ browserChannel trong agent.config.json). Có cấu hình mà
 *               trình duyệt đó không có trên máy thì báo lỗi, KHÔNG tự đổi sang trình duyệt khác.
 *   2. msedge : Microsoft Edge (Program Files (x86), Program Files, %LOCALAPPDATA%)
 *   3. chrome : Google Chrome (Program Files, Program Files (x86), %LOCALAPPDATA%)
 * Đúng các chỗ playwright-core tìm khi mở theo channel, nên tìm thấy ở đây là mở được.
 * Phiên bản lấy từ tên thư mục con dạng 159.0.4402.78 cạnh file exe (lấy số lớn nhất); không gọi PowerShell.
 */

export const BROWSERS = {
  msedge: { name: 'Microsoft Edge', exe: 'msedge.exe', sub: ['Microsoft', 'Edge', 'Application'], bases: ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA'] },
  chrome: { name: 'Google Chrome', exe: 'chrome.exe', sub: ['Google', 'Chrome', 'Application'], bases: ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'] },
};
export const DEFAULT_ORDER = ['msedge', 'chrome'];
const VERSION_DIR = /^\d+\.\d+\.\d+\.\d+$/;

function cmpVersion(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

export function realBrowserProbe() {
  return {
    exists: (p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    },
    listDir: (p) => {
      try {
        return fs.readdirSync(p);
      } catch {
        return [];
      }
    },
  };
}

/** Tìm một trình duyệt theo channel: trả { channel, name, path, version } hoặc null. */
export function findChannel(channel, { env, probe }) {
  const b = BROWSERS[channel];
  if (!b) return null;
  for (const key of b.bases) {
    const base = env[key];
    if (!base) continue;
    const dir = path.win32.join(base, ...b.sub);
    const exe = path.win32.join(dir, b.exe);
    if (!probe.exists(exe)) continue;
    const versions = probe.listDir(dir).filter((n) => VERSION_DIR.test(n)).sort(cmpVersion);
    return { channel, name: b.name, path: exe, version: versions.at(-1) ?? null };
  }
  return null;
}

/**
 * Trả { channel, name, path, version, source: 'config'|'auto', others: [...] }
 * hoặc { channel: null, ..., error } khi không có trình duyệt dùng được.
 */
export function locateBrowser({ env = process.env, platform = process.platform, probe = realBrowserProbe() } = {}) {
  const notFound = (error) => ({ channel: null, name: null, path: null, version: null, source: null, others: [], error });
  if (platform !== 'win32') {
    // Ngoài Windows (máy dev/test): để playwright-core tự tìm theo channel cấu hình.
    const channel = String(env.OPSHUB_BROWSER_CHANNEL ?? '').trim() || 'msedge';
    return { channel, name: BROWSERS[channel]?.name ?? channel, path: null, version: null, source: 'config', others: [] };
  }

  const configured = String(env.OPSHUB_BROWSER_CHANNEL ?? '').trim();
  if (configured) {
    if (!BROWSERS[configured]) {
      return notFound(`browserChannel "${configured.slice(0, 32)}" không hỗ trợ; dùng "msedge" (Microsoft Edge) hoặc "chrome" (Google Chrome).`);
    }
    const f = findChannel(configured, { env, probe });
    if (!f) return notFound(`Máy chưa cài ${BROWSERS[configured].name} (đặt trong browserChannel của agent.config.json). Cài trình duyệt đó hoặc bỏ dòng browserChannel để agent tự chọn.`);
    return { ...f, source: 'config', others: [] };
  }

  const found = DEFAULT_ORDER.map((c) => findChannel(c, { env, probe })).filter(Boolean);
  if (!found.length) return notFound('Máy chưa cài Microsoft Edge hoặc Google Chrome. Cài một trong hai rồi giao lại việc.');
  const [best, ...others] = found;
  return { ...best, source: 'auto', others };
}
