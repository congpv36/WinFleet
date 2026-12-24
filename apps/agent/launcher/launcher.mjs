import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXIT_UPDATE = 10;
const EXIT_CRASH = 4;
const EXIT_NO_RESTART = new Set([0, 1, 2, 3]);
const num = (name, def) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};
const T = {
  hangMs: num('OPSHUB_LAUNCHER_HANG_MS', 60_000),
  trialMs: num('OPSHUB_LAUNCHER_TRIAL_MS', 120_000),
  backoffMinMs: num('OPSHUB_LAUNCHER_BACKOFF_MS', 2000),
  backoffMaxMs: num('OPSHUB_LAUNCHER_BACKOFF_MAX_MS', 60_000),
  stableMs: num('OPSHUB_LAUNCHER_STABLE_MS', 60_000),
  trialCrashes: 3,
  crashLoopCount: 5,
  crashLoopWindowMs: num('OPSHUB_LAUNCHER_CRASH_WINDOW_MS', 10 * 60_000),
  crashPauseMs: num('OPSHUB_LAUNCHER_CRASH_PAUSE_MS', 5 * 60_000),
};

const args = process.argv.slice(2);
const argVal = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = path.resolve(argVal('--root') ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const configFile = path.resolve(argVal('--config') ?? path.join(root, 'agent.config.json'));
const versionsDir = path.join(root, 'versions');
const currentFile = path.join(root, 'current.json');
const badFile = path.join(root, 'bad-versions.json');

const log = (...a) => console.log(`${new Date().toISOString()} [giám sát]`, ...a);
const title = (s) => {
  try {
    process.title = `WinFleet Agent | ${s}`;
  } catch {
  }
};
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const cmp = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
const entryOf = (v) => path.join(versionsDir, v, 'agent', 'src', 'index.js');
const hasVersion = (v) => typeof v === 'string' && VERSION_RE.test(v) && fs.existsSync(entryOf(v));

function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function readCurrent() {
  try {
    const c = JSON.parse(fs.readFileSync(currentFile, 'utf8'));
    if (hasVersion(c.version)) return { version: c.version, previous: hasVersion(c.previous) ? c.previous : null, trial: !!c.trial };
  } catch {
  }
  const all = fs.existsSync(versionsDir) ? fs.readdirSync(versionsDir).filter(hasVersion).sort(cmp) : [];
  if (!all.length) return null;
  return { version: all.at(-1), previous: all.length > 1 ? all.at(-2) : null, trial: false };
}

function markBad(v) {
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(badFile, 'utf8'));
  } catch {
  }
  if (!list.includes(v)) list.push(v);
  writeJson(badFile, list);
}

function prune(cur) {
  for (const name of fs.existsSync(versionsDir) ? fs.readdirSync(versionsDir) : []) {
    if (name === cur.version || name === cur.previous) continue;
    if (VERSION_RE.test(name) || name.startsWith('.tam-')) {
      fs.rmSync(path.join(versionsDir, name), { recursive: true, force: true });
      log(`Đã xóa bản cũ ${name}`);
    }
  }
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}

let cur = readCurrent();
if (!cur) {
  console.error(`Không tìm thấy bản agent nào trong ${versionsDir}. Hãy giải nén lại toàn bộ file zip.`);
  process.exit(2);
}

let child = null;
let stopping = false;
let backoff = T.backoffMinMs;
let trialCrashes = 0;
let rollbackInfo = null;
let pendingUpdate = null;
let dataDir = null;
let crashTimes = [];

function noteCrash(startedAt, version, message) {
  if (!dataDir) return;
  const file = path.join(dataDir, 'last-crash.json');
  try {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number(old?.at) >= startedAt) return;
  } catch {
  }
  try {
    writeJson(file, { at: Date.now(), version, kind: 'launcher', message, where: null });
  } catch {
  }
}

function rollback(reason) {
  const bad = cur.version;
  if (!cur.previous) {
    log(`Bản ${bad} lỗi (${reason}) nhưng không còn bản trước để quay về; tiếp tục thử lại bản này.`);
    cur = { version: bad, previous: null, trial: false };
    writeJson(currentFile, cur);
    return;
  }
  log(`Bản ${bad} lỗi (${reason}). Quay về bản ${cur.previous}.`);
  title(`Bản ${bad} lỗi, quay về bản ${cur.previous}`);
  markBad(bad);
  cur = { version: cur.previous, previous: null, trial: false };
  writeJson(currentFile, cur);
  rollbackInfo = { from: bad, reason: `Bản ${bad} lỗi trên máy này (${reason}), đã quay về ${cur.version}` };
  trialCrashes = 0;
}

function start() {
  if (stopping) return;
  const v = cur.version;
  log(`Chạy agent bản ${v}${cur.trial ? ' (đang chạy thử sau cập nhật)' : ''}`);
  const env = { ...process.env, OPSHUB_INSTALL_DIR: root, OPSHUB_LAUNCHER: '1' };
  delete env.OPSHUB_ROLLED_BACK_FROM;
  delete env.OPSHUB_ROLLBACK_REASON;
  if (rollbackInfo) {
    env.OPSHUB_ROLLED_BACK_FROM = rollbackInfo.from;
    env.OPSHUB_ROLLBACK_REASON = rollbackInfo.reason;
  }
  const startedAt = Date.now();
  let lastAlive = Date.now();
  let connected = false;
  let killedFor = null;
  pendingUpdate = null;
  child = spawn(process.execPath, [entryOf(v), 'start', '--config', configFile], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env });

  child.on('message', (m) => {
    if (m?.t === 'alive') lastAlive = Date.now();
    else if (m?.t === 'data-dir' && typeof m.dir === 'string' && path.isAbsolute(m.dir)) dataDir = m.dir;
    else if (m?.t === 'connected') {
      lastAlive = Date.now();
      connected = true;
      rollbackInfo = null;
      if (cur.trial) {
        log(`Bản ${v} đã nối được Master: cập nhật thành công.`);
        cur = { ...cur, trial: false };
        writeJson(currentFile, cur);
        trialCrashes = 0;
        prune(cur);
      }
    } else if (m?.t === 'update-ready' && VERSION_RE.test(m.version ?? '')) pendingUpdate = m.version;
  });

  const watchdog = setInterval(() => {
    if (Date.now() - lastAlive > T.hangMs) {
      killedFor = 'treo';
      log(`Agent không phản hồi quá ${Math.round(T.hangMs / 1000)} giây: tắt và chạy lại.`);
      title('Agent treo, đang tắt và chạy lại');
      killTree(child);
    } else if (cur.trial && !connected && Date.now() - startedAt > T.trialMs) {
      killedFor = 'trial';
      log(`Bản ${v} không nối được Master sau ${Math.round(T.trialMs / 1000)} giây.`);
      killTree(child);
    }
  }, Math.min(1000, T.hangMs / 4));

  child.on('exit', (code, signal) => {
    clearInterval(watchdog);
    child = null;
    if (stopping) return process.exit(0);

    if (code === EXIT_UPDATE) {
      const nv = pendingUpdate;
      if (nv && hasVersion(nv) && fs.existsSync(path.join(versionsDir, nv, '.verified'))) {
        log(`Đổi sang bản ${nv} (bản trước: ${v}).`);
        cur = { version: nv, previous: v, trial: true };
        writeJson(currentFile, cur);
        trialCrashes = 0;
        backoff = T.backoffMinMs;
        return start();
      }
      log('Agent báo có bản mới nhưng không thấy bản đã kiểm, chạy lại bản hiện tại.');
      return setTimeout(start, T.backoffMinMs);
    }

    if (cur.trial) {
      if (killedFor === 'trial') {
        rollback('không nối được Master');
        return start();
      }
      trialCrashes += 1;
      if (trialCrashes >= T.trialCrashes) {
        rollback(`dừng bất thường ${trialCrashes} lần liên tiếp`);
        return start();
      }
      log(`Bản ${v} dừng bất thường (mã ${code ?? signal}) khi đang chạy thử, thử lại (${trialCrashes}/${T.trialCrashes}).`);
      return setTimeout(start, T.backoffMinMs);
    }

    if (killedFor !== 'treo' && EXIT_NO_RESTART.has(code)) {
      if (code !== 0) log(`Agent dừng (mã ${code}). Không chạy lại; xem thông báo phía trên.`);
      title(code === 0 ? 'Đã dừng' : 'Đã dừng do lỗi, xem thông báo trong cửa sổ');
      return process.exit(code);
    }
    if (code !== EXIT_CRASH) {
      noteCrash(startedAt, v, killedFor === 'treo' ? `Agent treo quá ${Math.round(T.hangMs / 1000)} giây, bộ giám sát đã tắt và chạy lại` : `Agent thoát bất thường (mã ${code ?? signal})`);
    }
    if (Date.now() - startedAt > T.stableMs) backoff = T.backoffMinMs;
    const nowMs = Date.now();
    crashTimes = [...crashTimes.filter((t) => nowMs - t < T.crashLoopWindowMs), nowMs];
    let wait = backoff;
    if (crashTimes.length >= T.crashLoopCount) {
      wait = Math.max(backoff, T.crashPauseMs);
      crashTimes = [];
      log(`Agent sập ${T.crashLoopCount} lần trong ${Math.round(T.crashLoopWindowMs / 60_000)} phút. Nghỉ ${Math.round(wait / 1000)} giây rồi mới chạy lại; báo quản trị nếu còn lặp.`);
    } else {
      log(`Agent dừng bất thường (mã ${code ?? signal}). Chạy lại sau ${Math.round(wait / 1000)} giây.`);
    }
    title(`Agent dừng bất thường, chạy lại sau ${Math.round(wait / 1000)} giây`);
    setTimeout(start, wait);
    backoff = Math.min(backoff * 2, T.backoffMaxMs);
  });
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    if (!child) process.exit(0);
    setTimeout(() => {
      killTree(child);
      process.exit(0);
    }, 5000).unref();
  });
}

start();
