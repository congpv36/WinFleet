import { execFile } from 'node:child_process';
import path from 'node:path';

const PS_TIMEOUT_MS = 10_000;
const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$p = @(Get-Process -Name $env:OPSHUB_APP_NAME | Where-Object { -not $_.Path -or $_.Path -eq $env:OPSHUB_APP_PATH })
$ids = @($p | ForEach-Object { $_.Id })
$ports = @(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $ids -contains $_.OwningProcess } | ForEach-Object { $_.LocalPort } | Sort-Object -Unique)
[pscustomobject]@{ pids = $ids; ports = $ports } | ConvertTo-Json -Compress
`;

const asArray = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

function scanProcess(exePath) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      {
        windowsHide: true,
        timeout: PS_TIMEOUT_MS,
        env: { ...process.env, OPSHUB_APP_NAME: path.win32.basename(exePath, '.exe'), OPSHUB_APP_PATH: exePath },
      },
      (err, stdout) => {
        if (err) return reject(new Error(`Không kiểm tra được ${path.win32.basename(exePath)} có đang chạy không`));
        try {
          resolve(JSON.parse(String(stdout)));
        } catch {
          reject(new Error(`Không đọc được danh sách tiến trình ${path.win32.basename(exePath)}`));
        }
      },
    );
  });
}

const isControlPort = (port) =>
  fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) }).then(
    async (r) => r.ok && typeof (await r.json()).webSocketDebuggerUrl === 'string',
    () => false,
  );

export async function findRunningApp(exePath, { scan = scanProcess, probe = isControlPort, attempts = 3, waitMs = 1000 } = {}) {
  let running = false;
  for (let i = 0; i < attempts; i++) {
    if (i) await new Promise((r) => setTimeout(r, waitMs));
    const found = await scan(exePath);
    running = asArray(found?.pids).length > 0;
    if (!running) return { running, endpoint: null };
    for (const port of asArray(found.ports)) {
      if (await probe(port).catch(() => false)) return { running, endpoint: `http://127.0.0.1:${port}` };
    }
  }
  return { running, endpoint: null };
}
