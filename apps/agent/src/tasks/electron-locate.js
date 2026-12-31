import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SOURCES = ['config', 'registry', 'shortcut', 'running', 'folder'];
const SOURCE_TEXT = { registry: 'Registry', shortcut: 'shortcut', running: 'tiến trình đang chạy', folder: 'thư mục thường gặp' };
const PS_TIMEOUT_MS = 15_000;

export function parseDisplayIcon(s) {
  const m = String(s ?? '').trim().match(/^"?([^",]+?)"?\s*(?:,\s*-?\d+)?$/);
  return m ? m[1].trim() : '';
}

const norm = (p) => path.win32.resolve(p).toLowerCase();
const editionOf = (app, p) => app.editions.findIndex((e) => `${e}.exe`.toLowerCase() === path.win32.basename(p).toLowerCase());

export function folderCandidates(app, env = process.env, driveExists = (d) => fs.existsSync(d)) {
  const out = [];
  for (let c = 67; c <= 90; c++) {
    const drive = `${String.fromCharCode(c)}:\\`;
    if (driveExists(drive)) out.push(...app.editions.map((e) => path.win32.join(drive, e, `${e}.exe`)));
  }
  for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs')]) {
    if (base) out.push(...app.editions.map((e) => path.win32.join(base, e, `${e}.exe`)));
  }
  return out;
}

const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$exes = @(ConvertFrom-Json $env:OPSHUB_APP_EXES | ForEach-Object { $_ })
$reg = @(); $lnk = @(); $run = @()
$keys = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
foreach ($k in (Get-ItemProperty $keys)) {
  if ("$($k.DisplayName)" -like "$env:OPSHUB_APP_PREFIX*") { $reg += [pscustomobject]@{ icon = "$($k.DisplayIcon)"; location = "$($k.InstallLocation)" } }
}
$dirs = @('C:\Users\*\Desktop', 'C:\Users\Public\Desktop', "$env:ProgramData\Microsoft\Windows\Start Menu\Programs", 'C:\Users\*\AppData\Roaming\Microsoft\Windows\Start Menu\Programs')
$sh = New-Object -ComObject WScript.Shell
# Mở rộng C:\Users\*\... thành từng thư mục trước: PowerShell 5.1 không tìm được khi vừa có * vừa -Recurse.
foreach ($pat in $dirs) {
  foreach ($d in (Get-Item -Path $pat)) {
    foreach ($f in (Get-ChildItem -LiteralPath $d.FullName -Filter "$env:OPSHUB_APP_PREFIX*.lnk" -Recurse -Depth 2 -File)) {
      $t = $sh.CreateShortcut($f.FullName).TargetPath
      if ($t) { $lnk += "$t" }
    }
  }
}
foreach ($p in (Get-CimInstance Win32_Process -Filter (($exes | ForEach-Object { "Name='$_'" }) -join ' OR '))) { if ($p.ExecutablePath) { $run += "$($p.ExecutablePath)" } }
$paths = @()
foreach ($r in $reg) {
  $i = $r.icon.Trim() -replace '^"?([^",]+?)"?\s*(,\s*-?\d+)?$', '$1'
  if ($i) { $paths += $i.Trim() }
  if ($r.location) { foreach ($e in $exes) { $paths += (Join-Path $r.location $e) } }
}
$paths += $lnk; $paths += $run
if ($env:OPSHUB_APP_EXTRA) { $paths += (ConvertFrom-Json $env:OPSHUB_APP_EXTRA) }
$info = @()
foreach ($p in ($paths | Select-Object -Unique)) {
  if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) {
    $v = (Get-Item -LiteralPath $p).VersionInfo
    $info += [pscustomobject]@{ path = "$p"; product = "$($v.ProductName)"; version = "$($v.ProductVersion)" }
  }
}
[pscustomobject]@{ registry = @($reg); shortcut = @($lnk); running = @($run); info = @($info) } | ConvertTo-Json -Depth 4 -Compress
`;

export function realProbe(app, { env = process.env } = {}) {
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
          { windowsHide: true, timeout: PS_TIMEOUT_MS, maxBuffer: 1 << 20, env: { ...env, OPSHUB_APP_EXTRA: JSON.stringify(extra), OPSHUB_APP_PREFIX: app.name, OPSHUB_APP_EXES: JSON.stringify(app.editions.map((e) => `${e}.exe`)) } },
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

export async function locateElectronApp(app, { env = process.env, platform = process.platform, probe } = {}) {
  const notFound = (error, searched = []) => ({ path: null, source: null, version: null, others: [], searched, error });
  if (platform !== 'win32') return notFound(`${app.name} chỉ chạy trên Windows`);
  probe ??= realProbe(app, { env });

  const configured = String(env[app.envVar] ?? '').trim();
  const folders = folderCandidates(app, env, probe.driveExists);
  const scan = await probe.scan(configured ? [configured, ...folders] : folders).catch(() => null);
  const info = new Map(asArray(scan?.info).map((i) => [norm(String(i.path)), i]));
  const versionOf = (p) => String(info.get(norm(p))?.version ?? '').trim() || null;

  if (configured) {
    if (!probe.exists(configured)) {
      return notFound(`Đường dẫn ${app.name} trong cấu hình không tồn tại: ${configured} (sửa ${app.configKey} trong agent.config.json)`, [
        { source: 'config', path: configured, reason: 'không có file' },
      ]);
    }
    return { path: configured, source: 'config', version: versionOf(configured), others: [] };
  }

  const candidates = [];
  for (const r of asArray(scan?.registry)) {
    const icon = parseDisplayIcon(r?.icon);
    if (icon) candidates.push({ source: 'registry', path: icon });
    if (r?.location && String(r.location).trim()) {
      for (const e of app.editions) candidates.push({ source: 'registry', path: path.win32.join(String(r.location).trim(), `${e}.exe`) });
    }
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
    const edition = editionOf(app, c.path);
    if (edition < 0) {
      searched.push({ ...c, reason: `không phải ${app.editions.map((e) => `${e}.exe`).join(' hoặc ')}` });
      continue;
    }
    if (!probe.exists(c.path)) {
      if (c.source !== 'folder') searched.push({ ...c, reason: 'không có file' });
      continue;
    }
    const i = info.get(key);
    if (i && String(i.product ?? '').trim().toLowerCase() !== app.editions[edition].toLowerCase()) {
      searched.push({ ...c, reason: `ProductName là "${String(i.product ?? '').slice(0, 40)}", không phải ${app.name}` });
      continue;
    }
    valid.push({ path: c.path, source: c.source, version: versionOf(c.path) });
  }

  if (!valid.length) {
    const where = ['registry', 'shortcut', 'running', 'folder'].map((s) => SOURCE_TEXT[s]).join(', ');
    return notFound(`Không tìm thấy ${app.label ?? app.name} trên máy này (đã tìm: ${where}). Cài app hoặc thêm ${app.configKey} vào agent.config.json.`, searched);
  }
  const [best, ...others] = valid.sort((a, b) => editionOf(app, a.path) - editionOf(app, b.path));
  return { ...best, others };
}
