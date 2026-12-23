// Tự cập nhật agent (chỉ khi chạy dưới bộ giám sát launcher.js của bản zip).
// Luồng: kiểm chữ ký Master + phiên bản -> ngừng nhận job, chờ job đang chạy xong -> tải -> kiểm kích thước, sha256
// -> giải nén vào versions/.tam-<v> -> kiểm nội dung -> đổi tên thành versions/<v> + đánh dấu .verified
// -> báo "ready" và thoát mã EXIT_UPDATE để bộ giám sát đổi sang bản mới.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { compareVersions, isVersion, verifyRelease } from '@opshub/shared';

export const DRAIN_MAX_MS = 15 * 60_000;
export const BAD_VERSIONS_FILE = 'bad-versions.json';

/** Danh sách bản bộ giám sát đã phải quay lui (bản lỗi): không cập nhật lên các bản này nữa. */
export function readBadVersions(installDir) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(installDir, BAD_VERSIONS_FILE), 'utf8'));
    return Array.isArray(v) ? v.filter(isVersion) : [];
  } catch {
    return [];
  }
}

/** Giải nén zip bằng tar.exe có sẵn của Windows (bsdtar); máy khác dùng tar (bsdtar trên macOS, cần unzip được). */
export function extractZip(zipFile, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-x', '-f', zipFile, '-C', destDir], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Giải nén thất bại: ${r.error?.message ?? r.stderr?.trim() ?? 'không rõ'}`);
}

/** Kiểm thư mục bản mới: có điểm chạy của agent và phiên bản trong code khớp phiên bản đã ký. */
export function checkVersionDir(dir, version) {
  const entry = path.join(dir, 'agent', 'src', 'index.js');
  if (!fs.existsSync(entry)) throw new Error('Gói cập nhật thiếu agent/src/index.js');
  if (!fs.existsSync(path.join(dir, 'agent', 'package.json'))) throw new Error('Gói cập nhật thiếu agent/package.json');
  const vfile = fs.readFileSync(path.join(dir, 'agent', 'src', 'version.js'), 'utf8');
  const m = vfile.match(/AGENT_VERSION\s*=\s*'([^']+)'/);
  if (!m || m[1] !== version) throw new Error(`Phiên bản trong gói (${m?.[1] ?? '?'}) khác phiên bản đã ký (${version})`);
}

/**
 * api: { cfg (agent.json), version, log, send, setDraining, waitIdle, installDir, exit, fetch?, extract? }
 * installDir = thư mục cài (có versions/); không có thì agent không chạy dưới bộ giám sát -> báo không hỗ trợ.
 */
export function createUpdater(api) {
  const fetchFn = api.fetch ?? globalThis.fetch;
  const extract = api.extract ?? extractZip;
  const drainMaxMs = api.drainMaxMs ?? DRAIN_MAX_MS;
  let busy = null; // phiên bản đang cập nhật
  let cancelled = false;

  const status = (version, state, error) => api.send({ t: 'update_status', version, state, ...(error ? { error } : {}) });

  function precheck(release, sig) {
    if (!verifyRelease(release, sig, api.cfg.masterPublicKey)) return 'Chữ ký bản cập nhật không hợp lệ';
    if (!isVersion(release.version) || !/^[0-9a-f]{64}$/.test(release.sha256 ?? '') || !(release.size > 0)) {
      return 'Thông tin bản cập nhật không hợp lệ';
    }
    if (compareVersions(release.version, api.version) <= 0) return `Bản ${release.version} không mới hơn bản đang chạy (${api.version})`;
    if (!api.installDir) return 'Agent không chạy dưới bộ giám sát (Run-Agent.bat bản 0.2.0 trở lên) nên không tự cập nhật được';
    if (readBadVersions(api.installDir).includes(release.version)) return `Bản ${release.version} đã bị quay lui trước đó trên máy này`;
    return null;
  }

  async function run(release) {
    const v = release.version;
    const versionsDir = path.join(api.installDir, 'versions');
    const tmpZip = path.join(versionsDir, `.tam-${v}.zip`);
    const tmpDir = path.join(versionsDir, `.tam-${v}`);
    const finalDir = path.join(versionsDir, v);
    const check = () => {
      if (cancelled) throw Object.assign(new Error('Đã hủy'), { cancelled: true });
    };
    try {
      api.setDraining(true);
      status(v, 'draining');
      api.log(`Có bản cập nhật ${v}: ngừng nhận việc mới, chờ các việc đang chạy xong`);
      const idle = await api.waitIdle(drainMaxMs);
      if (!idle) api.log('Hết thời gian chờ việc xong, vẫn tiếp tục cập nhật');
      check();

      status(v, 'downloading');
      api.log(`Đang tải bản ${v} (${(release.size / 1024 / 1024).toFixed(1)} MB)`);
      const res = await fetchFn(`${api.cfg.masterUrl.replace(/\/+$/, '')}/api/agent/releases/${v}`, {
        headers: { 'x-agent-id': api.cfg.agentId, 'x-agent-secret': api.cfg.secret },
      });
      if (!res.ok) throw new Error(`Tải bản cập nhật thất bại (HTTP ${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      check();
      if (buf.length !== release.size) throw new Error(`Kích thước tải về (${buf.length}) khác bản đã ký (${release.size})`);
      const digest = crypto.createHash('sha256').update(buf).digest('hex');
      if (digest !== release.sha256) throw new Error('Mã sha256 của gói tải về không khớp bản đã ký');

      fs.mkdirSync(versionsDir, { recursive: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
      fs.writeFileSync(tmpZip, buf);
      extract(tmpZip, tmpDir);
      checkVersionDir(tmpDir, v);
      check();
      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.renameSync(tmpDir, finalDir);
      fs.writeFileSync(path.join(finalDir, '.verified'), JSON.stringify({ version: v, sha256: digest, at: Date.now() }));

      status(v, 'ready');
      api.log(`Đã tải và kiểm xong bản ${v}. Khởi động lại bằng bản mới...`);
      api.exit(v);
    } catch (e) {
      api.setDraining(false);
      busy = null;
      if (e.cancelled) {
        api.log(`Đã hủy cập nhật lên ${v}, tiếp tục nhận việc`);
        return;
      }
      api.log(`Cập nhật lên ${v} thất bại: ${e.message}`);
      status(v, 'failed', e.message);
    } finally {
      fs.rmSync(tmpZip, { force: true });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return {
    enabled: !!api.installDir,
    /** Tin { t:'update', release, sig } từ Master. Trả Promise (để test chờ được). */
    async handle(msg) {
      const release = msg?.release;
      if (!release || typeof release !== 'object') return;
      if (busy) return; // đang cập nhật: bỏ qua lệnh lặp
      const err = precheck(release, msg.sig);
      if (err) {
        api.log(`Bỏ qua bản cập nhật ${release.version ?? '?'}: ${err}`);
        if (isVersion(release.version)) status(release.version, 'failed', err);
        return;
      }
      busy = release.version;
      cancelled = false;
      await run(release);
    },
    cancel(version) {
      if (busy && busy === version) cancelled = true;
    },
    get busy() {
      return busy;
    },
  };
}
