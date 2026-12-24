import path from 'node:path';
import readline from 'node:readline';
import { createAgent } from './agent.js';
import { enroll } from './enroll.js';
import { acquireLock } from './lock.js';
import { EXIT_UPDATE } from '@opshub/shared';
import { applyMachineConfig, ensureEnrolled, loadConfig } from './start.js';
import { createUpdater } from './updater.js';
import { formatStatus, setWindowTitle } from './status.js';
import { locatePlaywin } from './tasks/playwin-locate.js';
import { locateBrowser } from './tasks/browser-locate.js';
import { AGENT_VERSION } from './version.js';
import { EXIT_CRASH, describeError, lastCrash, writeCrash } from './crash.js';

const [cmd, ...rest] = process.argv.slice(2);
const flags = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') || rest[i + 1] === undefined ? true : rest[++i];
}
// Chạy dưới bộ giám sát (launcher.mjs của bản zip): có kênh IPC và thư mục cài -> tự cập nhật được.
const supervised = typeof process.send === 'function' && !!process.env.OPSHUB_INSTALL_DIR;
const ipc = (m) => {
  try {
    if (supervised && process.connected) process.send(m);
  } catch {
    /* bộ giám sát đã thoát */
  }
};
let onSupervisorGone = () => process.exit(0);
if (supervised) {
  // Báo "còn sống" ngay từ đầu, kể cả lúc đang chờ người dùng nhập mã enroll, để bộ giám sát không tắt nhầm.
  ipc({ t: 'alive' });
  setInterval(() => ipc({ t: 'alive' }), 5000).unref();
  // Bộ giám sát đã chết: dừng luôn để không thành agent mồ côi chạy ngầm.
  process.on('disconnect', () => onSupervisorGone());
}

// Lỗi không lường trước (exception/promise bị từ chối không ai bắt): ghi lý do vào thư mục danh tính để lần nối sau
// báo Master, rồi thoát mã EXIT_CRASH (4). Không để Node thoát mã 1: bộ giám sát coi mã 1 là lỗi cấu hình và KHÔNG chạy lại.
let crashDir = null;
let crashing = false;
function onCrash(kind, err) {
  if (crashing) return;
  crashing = true;
  const info = describeError(err);
  try {
    console.error(`\nAgent gặp lỗi không lường trước (${kind}): ${err?.stack ?? info.message}`);
  } catch {
    /* không in được */
  }
  if (crashDir) writeCrash(crashDir, { version: AGENT_VERSION, kind, ...info });
  process.exit(EXIT_CRASH);
}
process.on('uncaughtException', (e) => onCrash('uncaughtException', e));
process.on('unhandledRejection', (e) => onCrash('unhandledRejection', e));

const dirFromFlags = () => path.resolve(String(flags.dir ?? process.env.OPSHUB_AGENT_DIR ?? './agent-data'));

const usage = `WinFleet Agent ${AGENT_VERSION}
Cách dùng:
  node apps/agent/src/index.js enroll --master http://HOST:8080 --token MÃ_ENROLL [--dir THƯ_MỤC]   (tên agent do Master đặt lúc tạo mã)
  node apps/agent/src/index.js run [--dir THƯ_MỤC]
  node apps/agent/src/index.js start --config agent.config.json   (bản đóng gói: lần đầu hỏi mã enroll, sau đó chạy)`;

/**
 * Hỏi trên cửa sổ; trả null khi hết đầu vào (đóng cửa sổ, Ctrl+C).
 * Dùng hàng đợi dòng: nhập/dán nhiều dòng một lúc vẫn không mất dòng nào.
 */
function makeAsk() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, crlfDelay: Infinity });
  const lines = [];
  const waiting = [];
  let closed = false;
  rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : lines.push(l)));
  rl.on('close', () => {
    closed = true;
    while (waiting.length) waiting.shift()(null);
  });
  const ask = (q) => {
    process.stdout.write(q);
    if (lines.length) return Promise.resolve(lines.shift());
    if (closed) return Promise.resolve(null);
    return new Promise((resolve) => waiting.push(resolve));
  };
  return { ask, close: () => rl.close() };
}

/** Lấy khóa thư mục danh tính rồi chạy agent tới khi bị dừng. */
function runAgent(dir, { packaged = false, masterUrl } = {}) {
  const lock = acquireLock(dir);
  if (!lock.ok) {
    console.error(`Agent đang chạy rồi${lock.pid ? ` (tiến trình ${lock.pid})` : ''}, ở một cửa sổ khác. Không chạy thêm agent thứ hai.`);
    process.exit(3);
  }
  crashDir = dir;
  // Báo bộ giám sát thư mục danh tính: agent chết mà không kịp ghi lý do (treo, bị tắt) thì bộ giám sát ghi thay.
  ipc({ t: 'data-dir', dir });
  if (packaged) {
    console.log('');
    console.log(`Đang nối tới Master ${masterUrl} ... Đóng cửa sổ này (hoặc Ctrl+C) để dừng agent.`);
    console.log('');
  }
  // Bộ giám sát báo lại: bản mới vừa bị quay lui -> báo Master lỗi một lần khi nối được.
  let rollbackReport = process.env.OPSHUB_ROLLED_BACK_FROM
    ? { t: 'update_status', version: process.env.OPSHUB_ROLLED_BACK_FROM, state: 'failed', error: process.env.OPSHUB_ROLLBACK_REASON || 'Bản mới lỗi, đã quay về bản trước' }
    : null;
  let agent;
  try {
    agent = createAgent({
      dir,
      // Bản zip: kiểm thêm quyền ghi thư mục cài (tự cập nhật ghi vào đây).
      installDir: supervised ? process.env.OPSHUB_INSTALL_DIR : undefined,
      // Chỉ để thử tay khi NODE_ENV=test: giả đồng hồ máy lệch, không đổi giờ máy thật.
      ...(process.env.NODE_ENV === 'test' && Number(process.env.OPSHUB_TEST_CLOCK_OFFSET_MS)
        ? { now: () => Date.now() + Number(process.env.OPSHUB_TEST_CLOCK_OFFSET_MS) }
        : {}),
      // Dòng trạng thái tóm tắt trên thanh tiêu đề cửa sổ.
      onStatus: (s) => setWindowTitle(formatStatus(s)),
      // Tự tìm PlayWin và trình duyệt trên máy, báo Master (trang Agent hiện đường dẫn hoặc "Không thấy PlayWin").
      detectApps: async () => ({ playwin: await locatePlaywin(), browser: locateBrowser() }),
      revokeHint: packaged ? `Xóa thư mục ${dir} rồi chạy lại Run-Agent để đăng ký lại.` : undefined,
      onConnected: () => {
        ipc({ t: 'connected' });
        if (rollbackReport) {
          agent.send(rollbackReport);
          rollbackReport = null;
        }
      },
      createUpdater: (api) =>
        createUpdater({
          ...api,
          installDir: supervised ? process.env.OPSHUB_INSTALL_DIR : undefined,
          exit: (version) => {
            ipc({ t: 'update-ready', version });
            // Chờ một chút cho tin "ready" kịp gửi tới Master rồi mới thoát.
            setTimeout(() => {
              agent.stop();
              lock.release();
              process.exit(EXIT_UPDATE);
            }, 500);
          },
        }),
    });
  } catch (e) {
    lock.release();
    console.error(`Không đọc được ${path.join(dir, 'agent.json')}. Hãy chạy lệnh enroll trước.\n${e.message}`);
    process.exit(1);
  }
  agent.start();
  // Chỉ để test (NODE_ENV=test): giả agent sập MỘT lần (chưa có lần sập nào ghi lại) sau N ms,
  // kiểm đường ghi lý do + bộ giám sát chạy lại + báo Master.
  if (process.env.NODE_ENV === 'test' && Number(process.env.OPSHUB_TEST_CRASH_AFTER_MS) > 0 && !lastCrash(dir)) {
    setTimeout(() => {
      throw new Error('Thử sập (OPSHUB_TEST_CRASH_AFTER_MS)');
    }, Number(process.env.OPSHUB_TEST_CRASH_AFTER_MS));
  }
  const stop = () => {
    agent.stop();
    lock.release();
    setWindowTitle('WinFleet Agent | Đã dừng');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop); // đóng cửa sổ console trên Windows
  onSupervisorGone = stop;
}

if (cmd === 'enroll') {
  if (!flags.master || !flags.token) {
    console.error(usage);
    process.exit(2);
  }
  const dir = dirFromFlags();
  try {
    const cfg = await enroll({ masterUrl: String(flags.master), token: String(flags.token), name: flags.name && String(flags.name), dir });
    console.log(`Đã đăng ký với tên "${cfg.name}". agentId=${cfg.agentId}\nDanh tính lưu tại ${path.join(dir, 'agent.json')}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
} else if (cmd === 'run') {
  runAgent(dirFromFlags());
} else if (cmd === 'start') {
  let cfg;
  try {
    cfg = loadConfig(path.resolve(String(flags.config ?? 'agent.config.json')));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  applyMachineConfig(cfg);
  console.log(`WinFleet Agent ${AGENT_VERSION}`);
  console.log(`Danh tính máy lưu tại: ${cfg.dataDir}`);
  setWindowTitle(`WinFleet Agent | Đang khởi động | v${AGENT_VERSION}`);
  const { ask, close } = makeAsk();
  const ok = await ensureEnrolled({ dir: cfg.dataDir, masterUrl: cfg.masterUrl, ask, print: (s) => console.log(s) });
  close();
  if (!ok) process.exit(1);
  runAgent(cfg.dataDir, { packaged: true, masterUrl: cfg.masterUrl });
} else if (cmd === '--help' || cmd === 'help' || cmd === '--version') {
  console.log(usage);
} else {
  console.error(usage);
  process.exit(2);
}
