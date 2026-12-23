// Đóng gói agent thành file zip cho máy khách: kèm node.exe, bấm đúp Run-Agent.bat là chạy.
//   npm run pack:agent                      (địa chỉ Master lấy từ pack.config.json ở thư mục gốc)
//   npm run pack:agent -- --master http://IP:8080 [--out release] [--no-node] [--data-dir "%LOCALAPPDATA%\OpsHub\agent"]
// Tham số dòng lệnh được ưu tiên hơn pack.config.json.
// Chỉ chép theo danh sách cho phép, rồi kiểm lại: gói không được chứa danh tính, trạng thái hay dữ liệu Master.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACK_NAME = 'opshub-agent';
export const UPDATE_FORMAT = 'opshub-agent-update';
export const PACK_CONFIG = path.join(ROOT, 'pack.config.json');
export const DEFAULT_DATA_DIR = '%LOCALAPPDATA%\\OpsHub\\agent';
/** Thư viện agent cần lúc chạy (phải không có phụ thuộc con, xem checkNoSubDeps). */
const RUNTIME_DEPS = ['ws', 'playwright-core'];
/** Tên file/thư mục không bao giờ được nằm trong gói. */
const FORBIDDEN = [/^agent\.json$/i, /^state\.json(\.tmp)?$/i, /^agent\.lock$/i, /^\.env/i, /\.db(-wal|-shm)?$/i, /^agent-data$/i, /^data$/i];

function findModule(name) {
  for (const base of [path.join(ROOT, 'apps', 'agent'), ROOT]) {
    const dir = path.join(base, 'node_modules', name);
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  throw new Error(`Không tìm thấy thư viện ${name}. Chạy "npm install" trước.`);
}

function checkNoSubDeps(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const deps = Object.keys(pkg.dependencies ?? {});
  if (deps.length) throw new Error(`${pkg.name} có phụ thuộc con (${deps.join(', ')}): cần thêm vào RUNTIME_DEPS của scripts/pack-agent.js.`);
}

const copyDir = (src, dst) =>
  fs.cpSync(src, dst, { recursive: true, dereference: true, filter: (p) => !FORBIDDEN.some((re) => re.test(path.basename(p))) });

/** Văn bản cho Windows: xuống dòng CRLF, có BOM để Notepad cũ hiện đúng tiếng Việt. */
const writeWinText = (file, text) => fs.writeFileSync(file, '\uFEFF' + text.replace(/\r?\n/g, '\r\n'));

/** Liệt kê mọi file/thư mục trong gói vi phạm FORBIDDEN. */
export function findForbidden(dir) {
  const bad = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (FORBIDDEN.some((re) => re.test(e.name))) bad.push(path.join(e.parentPath ?? e.path, e.name));
  }
  return bad;
}

function zipDir(parent, names, outFile) {
  // Windows 10+ có sẵn bsdtar (tar.exe) nén được zip; dùng đúng bản trong System32 (tar của Git Bash là GNU, không làm zip).
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-a', '-c', '-f', outFile, '-C', parent, ...[].concat(names)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Nén zip thất bại: ${r.error?.message ?? r.stderr}`);
}

/** Đóng gói; trả { zip, size, files }. */
export function packAgent({ master, out = path.join(ROOT, 'release'), withNode = true, dataDir = DEFAULT_DATA_DIR, version: versionOverride, note, warn = console.warn }) {
  if (!/^https?:\/\/[^\s/]+/i.test(master ?? '')) throw new Error('Thiếu hoặc sai --master (ví dụ --master http://103.0.0.1:8080).');
  const masterUrl = master.replace(/\/+$/, '');
  if (/IP_MASTER/i.test(masterUrl)) throw new Error('Địa chỉ Master vẫn là mẫu (IP_MASTER): sửa "masterUrl" trong pack.config.json.');
  if (/\/\/(localhost|127\.|\[::1\])/i.test(masterUrl)) warn(`Cảnh báo: --master ${masterUrl} chỉ dùng được trên chính máy này; máy khác sẽ không nối được.`);
  if (versionOverride !== undefined && !/^\d+\.\d+\.\d+$/.test(versionOverride)) throw new Error(`--version phải dạng x.y.z (nhận: ${versionOverride})`);
  if (note !== undefined && typeof note !== 'string') throw new Error('--note cần một đoạn chữ, ví dụ --note "Sửa lỗi đăng nhập"');
  const noteText = (note ?? '').trim();
  if (noteText.length > 500) throw new Error(`--note dài quá 500 ký tự (${noteText.length})`);
  const version =
    versionOverride ?? (fs.readFileSync(path.join(ROOT, 'apps/agent/src/version.js'), 'utf8').match(/AGENT_VERSION\s*=\s*'([^']+)'/) ?? [])[1] ?? '0.0.0';

  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'opshub-pack-'));
  try {
    const pkg = path.join(stage, PACK_NAME);
    // Bố cục: launcher/ (bộ giám sát, không tự cập nhật) + versions/<v>/ (agent + thư viện, tự cập nhật được) + current.json.
    const vdir = path.join(pkg, 'versions', version);
    // Code agent + package.json (có "type": "module", thiếu là Node đọc sai cú pháp import).
    copyDir(path.join(ROOT, 'apps/agent/src'), path.join(vdir, 'agent/src'));
    fs.copyFileSync(path.join(ROOT, 'apps/agent/package.json'), path.join(vdir, 'agent/package.json'));
    if (versionOverride) fs.writeFileSync(path.join(vdir, 'agent/src/version.js'), `export const AGENT_VERSION = '${version}';\n`);
    // Gói dùng chung: chép thật (trong repo là symlink của workspace).
    copyDir(path.join(ROOT, 'packages/shared/src'), path.join(vdir, 'node_modules/@opshub/shared/src'));
    fs.copyFileSync(path.join(ROOT, 'packages/shared/package.json'), path.join(vdir, 'node_modules/@opshub/shared/package.json'));
    for (const name of RUNTIME_DEPS) {
      const dir = findModule(name);
      checkNoSubDeps(dir);
      copyDir(dir, path.join(vdir, 'node_modules', name));
    }
    fs.mkdirSync(path.join(pkg, 'launcher'));
    fs.copyFileSync(path.join(ROOT, 'apps/agent/launcher/launcher.mjs'), path.join(pkg, 'launcher/launcher.mjs'));
    fs.writeFileSync(path.join(pkg, 'current.json'), JSON.stringify({ version, previous: null }, null, 2) + '\n');
    fs.copyFileSync(path.join(ROOT, 'apps/agent/pack/Run-Agent.bat'), path.join(pkg, 'Run-Agent.bat'));
    writeWinText(path.join(pkg, 'HUONG-DAN.txt'), fs.readFileSync(path.join(ROOT, 'apps/agent/pack/HUONG-DAN.txt'), 'utf8'));
    fs.writeFileSync(path.join(pkg, 'agent.config.json'), JSON.stringify({ masterUrl, dataDir }, null, 2) + '\n');
    if (withNode) {
      fs.mkdirSync(path.join(pkg, 'node'));
      fs.copyFileSync(process.execPath, path.join(pkg, 'node', process.platform === 'win32' ? 'node.exe' : 'node'));
    }

    const bad = findForbidden(pkg);
    if (bad.length) throw new Error(`Gói chứa file không được phép, dừng lại:\n  ${bad.join('\n  ')}`);

    fs.mkdirSync(out, { recursive: true });
    const zip = path.join(path.resolve(out), `${PACK_NAME}-v${version}.zip`);
    fs.rmSync(zip, { force: true });
    zipDir(stage, PACK_NAME, zip);
    // Bản cập nhật (.update): dòng JSON mô tả + zip của versions/<v> (không kèm node.exe). Tải lên Master trang Cập nhật.
    const inner = path.join(stage, 'update.zip');
    zipDir(vdir, ['agent', 'node_modules'], inner);
    // Ghi chú (--note) đi kèm dòng mô tả; Master lấy làm ghi chú bản phát hành nếu lúc tải lên không nhập ghi chú khác.
    const header = JSON.stringify({ format: UPDATE_FORMAT, version, protocol: 1, createdAt: Date.now(), ...(noteText ? { note: noteText } : {}) });
    const update = path.join(path.resolve(out), `${PACK_NAME}-${version}.update`);
    fs.writeFileSync(update, Buffer.concat([Buffer.from(header + '\n'), fs.readFileSync(inner)]));
    const files = fs.readdirSync(pkg, { recursive: true }).length;
    return { zip, size: fs.statSync(zip).size, update, updateSize: fs.statSync(update).size, files, masterUrl, version };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

/** Đọc pack.config.json (không bắt buộc). Không có file thì trả {}; file hỏng thì báo lỗi. */
export function loadPackConfig(file = PACK_CONFIG) {
  if (!fs.existsSync(file)) return {};
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { masterUrl: typeof c.masterUrl === 'string' ? c.masterUrl.trim() : undefined, dataDir: typeof c.dataDir === 'string' ? c.dataDir.trim() : undefined, out: typeof c.out === 'string' ? c.out.trim() : undefined };
  } catch (e) {
    throw new Error(`Không đọc được ${file}: ${e.message}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const val = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  try {
    const conf = loadPackConfig();
    const master = val('--master') ?? conf.masterUrl;
    if (!master) {
      throw new Error(
        `Chưa có địa chỉ Master. Tạo file pack.config.json ở thư mục gốc (chép từ pack.config.example.json) với "masterUrl", hoặc chạy:\n  npm run pack:agent -- --master http://IP_MASTER:8080`,
      );
    }
    const out = val('--out') ?? conf.out;
    const r = packAgent({
      master,
      out: out ? path.resolve(ROOT, out) : undefined,
      withNode: !args.includes('--no-node'),
      dataDir: val('--data-dir') ?? conf.dataDir ?? DEFAULT_DATA_DIR,
      version: val('--version'),
      note: args.includes('--note') ? (val('--note') ?? null) : undefined,
    });
    console.log(`Đã tạo ${r.zip}`);
    console.log(`  Bản cài đặt: phiên bản ${r.version}, Master ${r.masterUrl}, ${r.files} mục, ${(r.size / 1024 / 1024).toFixed(1)} MB`);
    console.log(`Đã tạo ${r.update}`);
    console.log(`  Bản cập nhật (tải lên Master, trang Cập nhật): ${(r.updateSize / 1024 / 1024).toFixed(1)} MB`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
