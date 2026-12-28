import { spawn } from 'node:child_process';
import readline from 'node:readline';

const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class WfWin {
  public delegate bool Cb(IntPtr h, IntPtr l);
  public struct Rc { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Cb p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Cb p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")] static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")] static extern IntPtr SendStr(IntPtr h, uint m, IntPtr w, string l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW")] static extern IntPtr SendPtr(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll", EntryPoint="PostMessageW")] static extern bool Post(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rc r);
  public static string Text(long h) { var s = new StringBuilder(2048); IntPtr r; SendText((IntPtr)h, 0x0D, (IntPtr)2048, s, 2, 500, out r); return s.ToString(); }
  public static string Cls(long h) { var s = new StringBuilder(256); GetClassName((IntPtr)h, s, 256); return s.ToString(); }
  public static bool Masked(long h) { IntPtr r; SendPtr((IntPtr)h, 0xD2, IntPtr.Zero, IntPtr.Zero, 2, 500, out r); return r != IntPtr.Zero; }
  public static uint Pid(long h) { uint p; GetWindowThreadProcessId((IntPtr)h, out p); return p; }
  public static bool Visible(long h) { return IsWindowVisible((IntPtr)h); }
  public static Rc Rect(long h) { Rc r; GetWindowRect((IntPtr)h, out r); return r; }
  public static bool SetText(long h, string v) { IntPtr r; return SendStr((IntPtr)h, 0x0C, IntPtr.Zero, v, 2, 3000, out r) != IntPtr.Zero && Text(h) == v; }
  public static bool Click(long h) { return Post((IntPtr)h, 0xF5, IntPtr.Zero, IntPtr.Zero); }
  public static bool Close(long h) { return Post((IntPtr)h, 0x10, IntPtr.Zero, IntPtr.Zero); }
  public static long[] Tops() { var l = new List<long>(); EnumWindows((h, x) => { l.Add((long)h); return true; }, IntPtr.Zero); return l.ToArray(); }
  public static long[] Kids(long p) { var l = new List<long>(); EnumChildWindows((IntPtr)p, (h, x) => { l.Add((long)h); return true; }, IntPtr.Zero); return l.ToArray(); }
}
'@
function Describe([long]$h) {
  $r = [WfWin]::Rect($h)
  $c = [WfWin]::Cls($h)
  $m = ($c -match 'EDIT') -and [WfWin]::Masked($h)
  $t = ''
  if (-not $m) { $t = [WfWin]::Text($h) }
  return @{ hwnd = $h; pid = [int][WfWin]::Pid($h); cls = $c; text = $t; masked = $m; visible = [WfWin]::Visible($h); x = $r.L; y = $r.T; w = $r.R - $r.L; h = $r.B - $r.T }
}
function Reply($o) {
  $j = ConvertTo-Json -InputObject $o -Depth 6 -Compress
  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($j)))
}
Reply @{ ok = $true }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $q = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)) | ConvertFrom-Json
    $v = $null
    if ($q.op -eq 'processes') {
      $v = @(Get-Process | Where-Object { $q.names -contains $_.ProcessName } | ForEach-Object { @{ pid = $_.Id; name = $_.ProcessName; path = "$($_.Path)" } })
    } elseif ($q.op -eq 'windows') {
      $v = @([WfWin]::Tops() | Where-Object { ($q.pids -contains [int][WfWin]::Pid($_)) -and [WfWin]::Visible($_) } | ForEach-Object { Describe $_ })
    } elseif ($q.op -eq 'children') {
      $v = @([WfWin]::Kids([long]$q.hwnd) | Where-Object { [WfWin]::Visible($_) } | ForEach-Object { Describe $_ })
    } elseif ($q.op -eq 'setText') {
      $v = [WfWin]::SetText([long]$q.hwnd, [string]$q.text)
    } elseif ($q.op -eq 'click') {
      $v = [WfWin]::Click([long]$q.hwnd)
    } elseif ($q.op -eq 'close') {
      $v = [WfWin]::Close([long]$q.hwnd)
    } else { throw 'unknown op' }
    Reply @{ ok = $true; value = $v }
  } catch { Reply @{ ok = $false; error = "$($_.Exception.Message)" } }
}
`;

const START_TIMEOUT_MS = 30_000;
const CALL_TIMEOUT_MS = 20_000;

export async function openWin32Bridge() {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS_SCRIPT, 'utf16le').toString('base64')], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let waiting = null;
  let dead = null;
  const settle = (fn) => {
    const w = waiting;
    waiting = null;
    if (w) {
      clearTimeout(w.timer);
      fn(w);
    }
  };
  const die = (message) => {
    dead ??= new Error(message);
    settle((w) => w.reject(dead));
  };
  child.on('error', (e) => die(`Không chạy được PowerShell: ${e.message}`));
  child.on('exit', () => die('PowerShell điều khiển cửa sổ đã dừng'));
  child.stdin.on('error', () => {});
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    settle((w) => {
      try {
        const r = JSON.parse(Buffer.from(line, 'base64').toString('utf8'));
        if (r.ok) w.resolve(r.value);
        else w.reject(new Error(r.error));
      } catch {
        w.reject(new Error('PowerShell trả dữ liệu không đọc được'));
      }
    });
  });
  const next = (timeoutMs) =>
    new Promise((resolve, reject) => {
      if (dead) return reject(dead);
      const timer = setTimeout(() => {
        die('PowerShell điều khiển cửa sổ không trả lời');
        child.kill();
      }, timeoutMs);
      waiting = { resolve, reject, timer };
    });
  let chain = next(START_TIMEOUT_MS);
  const call = (msg) => {
    const p = chain
      .catch(() => {})
      .then(() => {
        const reply = next(CALL_TIMEOUT_MS);
        if (!dead) child.stdin.write(Buffer.from(JSON.stringify(msg)).toString('base64') + '\n');
        return reply;
      });
    chain = p;
    return p;
  };
  await chain;
  return {
    processes: async (names) => (await call({ op: 'processes', names })) ?? [],
    windows: async (pids) => (await call({ op: 'windows', pids })) ?? [],
    children: async (hwnd) => (await call({ op: 'children', hwnd })) ?? [],
    setText: (hwnd, text) => call({ op: 'setText', hwnd, text }),
    click: (hwnd) => call({ op: 'click', hwnd }),
    close: (hwnd) => call({ op: 'close', hwnd }),
    dispose() {
      child.stdin.end();
      setTimeout(() => child.kill(), 1000).unref();
    },
  };
}
