import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Agent tự tìm PlayWin trên máy, không cần sửa cấu hình (Master KHÔNG gửi được đường dẫn exe).
 *
 * Thứ tự (gặp file hợp lệ đầu tiên là chọn; các bản khác vẫn ghi vào `others` để cảnh báo trên Master):
 *   1. config   : OPSHUB_PLAYWIN_EXE (đặt từ playwinExe trong agent.config.json). Có cấu hình mà file không có
 *                 thì báo lỗi, KHÔNG tự tìm tiếp (người quản trị đã chỉ định).
 *   2. registry : mục gỡ cài đặt có DisplayName "PlayWin..." (DisplayIcon hoặc InstallLocation).
 *   3. shortcut : PlayWin*.lnk trên Desktop / Start Menu của mọi user.
 *   4. running  : PlayWin.exe đang chạy.
 *   5. folder   : X:\PlayWin\PlayWin.exe trên mọi ổ, Program Files, %LOCALAPPDATA%\Programs. Không quét cả ổ.
 * Mỗi ứng viên phải: tồn tại, tên file PlayWin.exe, ProductName trong file là "PlayWin" (nếu đọc được).
 */

export const EXE_NAME = 'PlayWin.exe';
export const SOURCES = ['config', 'registry', 'shortcut', 'running', 'folder'];
const SOURCE_TEXT = { registry: 'Registry', shortcut: 'shortcut', running: 'tiến trình đang chạy', folder: 'thư mục thường gặp' };
const PS_TIMEOUT_MS = 15_000;

/** DisplayIcon dạng `"C:\x\PlayWin.exe",0` hoặc `C:\x\PlayWin.exe,0` -> `C:\x\PlayWin.exe`. */
export function parseDisplayIcon(s) {
  const m = String(s ?? '').trim().match(/^"?([^",]+?)"?\s*(?:,\s*-?\d+)?$/);
  return m ? m[1].trim() : '';
}

const norm = (p) => path.win32.resolve(p).toLowerCase();

/** Các thư mục thường gặp (bước 5). */
export function folderCandidates(env = process.env, driveExists = (d) => fs.existsSync(d)) {
  const out = [];
  for (let c = 67; c <= 90; c++) {
    const drive = `${String.fromCharCode(c)}:\\`;
    if (driveExists(drive)) out.push(path.win32.join(drive, 'PlayWin', EXE_NAME));
  }
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')]) {
    if (base) out.push(path.win32.join(base, 'PlayWin', EXE_NAME));
  }
  return out;
}

// Script PowerShell CỐ ĐỊNH: không ghép chuỗi từ dữ liệu ngoài. Đường dẫn cần đọc thông tin thêm
// được truyền qua biến môi trường OPSHUB_PW_EXTRA (JSON), PowerShell đọc như dữ liệu.
const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$reg = @(); $lnk = @(); $run = @()
$keys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
foreach ($k in (Get-ItemProperty $keys)) {
  if ("$($k.DisplayName)" -like 'PlayWin*') { $reg += [pscustomobject]@{ icon = "$($k.DisplayIcon)"; location = "$($k.InstallLocation)" } }
}
$dirs = @('C:\Users\*\Desktop', 'C:\Users\Public\Desktop', "$env:ProgramData\Microsoft\Windows\Start Menu\Programs", 'C:\Users\*\AppData\Roaming\Microsoft\Windows\Start Menu\Programs')
$sh = New-Object -ComObject WScript.Shell
# Mở rộng C:\Users\*\... thành từng thư mục trước: PowerShell 5.1 không tìm được khi vừa có * vừa -Recurse.
foreach ($pat in $dirs) {
  foreach ($d in (Get-Item -Path $pat)) {
    foreach ($f in (Get-ChildItem -LiteralPath $d.FullName -Filter 'PlayWin*.lnk' -Recurse -Depth 2 -File)) {
      $t = $sh.CreateShortcut($f.FullName).TargetPath
      if ($t) { $lnk += "$t" }
    }
  }
}
foreach ($p in (Get-CimInstance Win32_Process -Filter "Name='PlayWin.exe'")) { if ($p.ExecutablePath) { $run += "$($p.ExecutablePath)" } }
$paths = @()
foreach ($r in $reg) {
  $i = $r.icon.Trim() -replace '^"?([^",]+?)"?\s*(,\s*-?\d+)?$', '$1'
  if ($i) { $paths += $i.Trim() }
  if ($r.location) { $paths += (Join-Path $r.location 'PlayWin.exe') }
}
$paths += $lnk; $paths += $run
if ($env:OPSHUB_PW_EXTRA) { $paths += (ConvertFrom-Json $env:OPSHUB_PW_EXTRA) }
$info = @()
foreach ($p in ($paths | Select-Object -Unique)) {
  if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) {
    $v = (Get-Item -LiteralPath $p).VersionInfo
    $info += [pscustomobject]@{ path = "$p"; product = "$($v.ProductName)"; version = "$($v.ProductVersion)" }
  }
}
[pscustomobject]@{ registry = @($reg); shortcut = @($lnk); running = @($run); info = @($info) } | ConvertTo-Json -Depth 4 -Compress
`;

/** Probe thật: một lần gọi PowerShell. Lỗi/hết giờ thì trả null (vẫn tìm được ở thư mục thường gặp). */
export function realProbe({ env = process.env } = {}) {
  return {
    exists: (p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    },
    driveExists: (d) => fs.existsSync(d),
    scan: (extra) =>
      new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
          { windowsHide: true, timeout: PS_TIMEOUT_MS, maxBuffer: 1 << 20, env: { ...env, OPSHUB_PW_EXTRA: JSON.stringify(extra) } },
          (err, stdout) => {
            if (err) return resolve(null);
            try {
              resolve(JSON.parse(String(stdout).trim() || 'null'));
            } catch {
              resolve(null);
            }
          },
        );
      }),
  };
}

const asArray = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

/**
 * Tìm PlayWin. Trả { path, source, version, others: [{path, source, version}] }
 * hoặc { path: null, source: null, version: null, others: [], searched: [...], error }.
 */
export async function locatePlaywin({ env = process.env, platform = process.platform, probe } = {}) {
  const notFound = (error, searched = []) => ({ path: null, source: null, version: null, others: [], searched, error });
  if (platform !== 'win32') return notFound('PlayWin chỉ chạy trên Windows');
  probe ??= realProbe({ env });

  const configured = String(env.OPSHUB_PLAYWIN_EXE ?? '').trim();
  const folders = folderCandidates(env, probe.driveExists);
  const scan = await probe.scan(configured ? [configured, ...folders] : folders).catch(() => null);
  const info = new Map(asArray(scan?.info).map((i) => [norm(String(i.path)), i]));
  const versionOf = (p) => String(info.get(norm(p))?.version ?? '').trim() || null;

  // 1. Cấu hình tay: dùng đúng file đó hoặc báo lỗi.
  if (configured) {
    if (!probe.exists(configured)) {
      return notFound(`Đường dẫn PlayWin trong cấu hình không tồn tại: ${configured} (sửa playwinExe trong agent.config.json)`, [
        { source: 'config', path: configured, reason: 'không có file' },
      ]);
    }
    return { path: configured, source: 'config', version: versionOf(configured), others: [] };
  }

  // 2-5. Gom ứng viên theo thứ tự ưu tiên.
  const candidates = [];
  for (const r of asArray(scan?.registry)) {
    const icon = parseDisplayIcon(r?.icon);
    if (icon) candidates.push({ source: 'registry', path: icon });
    if (r?.location && String(r.location).trim()) candidates.push({ source: 'registry', path: path.win32.join(String(r.location).trim(), EXE_NAME) });
  }
  for (const p of asArray(scan?.shortcut)) candidates.push({ source: 'shortcut', path: String(p) });
  for (const p of asArray(scan?.running)) candidates.push({ source: 'running', path: String(p) });
  for (const p of folders) candidates.push({ source: 'folder', path: p });

  const searched = [];
  const valid = [];
  const seen = new Set();
  for (const c of candidates) {
    if (!c.path) continue;
    const key = norm(c.path);
    if (seen.has(key)) continue;
    seen.add(key);
    if (path.win32.basename(c.path).toLowerCase() !== EXE_NAME.toLowerCase()) {
      searched.push({ ...c, reason: `không phải ${EXE_NAME}` });
      continue;
    }
    if (!probe.exists(c.path)) {
      if (c.source !== 'folder') searched.push({ ...c, reason: 'không có file' });
      continue;
    }
    const i = info.get(key);
    // Đọc được thông tin file mà ProductName khác "PlayWin" thì loại (chống mở nhầm file).
    if (i && String(i.product ?? '').trim().toLowerCase() !== 'playwin') {
      searched.push({ ...c, reason: `ProductName là "${String(i.product ?? '').slice(0, 40)}", không phải PlayWin` });
      continue;
    }
    valid.push({ path: c.path, source: c.source, version: versionOf(c.path) });
  }

  if (!valid.length) {
    const where = ['registry', 'shortcut', 'running', 'folder'].map((s) => SOURCE_TEXT[s]).join(', ');
    return notFound(`Không tìm thấy PlayWin trên máy này (đã tìm: ${where}). Cài PlayWin hoặc thêm playwinExe vào agent.config.json.`, searched);
  }
  const [best, ...others] = valid;
  return { ...best, others };
}
