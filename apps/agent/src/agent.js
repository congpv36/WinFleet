import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { CLOSE, PROTOCOL_VERSION, validateParams, verifyJob } from '@opshub/shared';
import { openState } from './state.js';
import { checkHealth, healthCounts, healthKey, preflight } from './health.js';
import { lastCrash, markCrashSent, pendingCrash } from './crash.js';
import { builtinTasks } from './tasks/index.js';
import { AGENT_VERSION } from './version.js';

const CLOCK_SKEW_GRACE_MS = 60_000;

/** Giải thích các mã Master đóng kết nối mà người dùng cần làm gì đó (mã khác: mạng chập chờn, tự thử lại). */
export function closeHint(code, revokeHint) {
  if (code === CLOSE.REVOKED)
    return `Agent này đã bị THU HỒI trên Master, sẽ không nối lại được. ${revokeHint ?? 'Muốn dùng lại máy này phải enroll lại (xóa agent.json cũ).'}`;
  if (code === CLOSE.AUTH_FAILED)
    return `Master không nhận danh tính của agent này (sai secret hoặc Master đã đổi dữ liệu). ${revokeHint ?? 'Cần enroll lại.'}`;
  if (code === CLOSE.REPLACED) return 'Một agent khác đang dùng CÙNG danh tính này (chép nhầm thư mục danh tính sang máy khác?). Mỗi máy phải enroll riêng.';
  return null;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Quá thời gian ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Agent chạy trên máy khách. Luôn là bên chủ động nối ra Master (outbound), nên máy khách
 * không phải mở cổng. Việc nhận vào đi qua 4 cửa: ký số -> đúng agent -> chống chạy lặp -> whitelist.
 */
export function createAgent(opts) {
  const dir = opts.dir;
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'agent.json'), 'utf8'));
  const log = opts.log ?? ((...a) => console.log(new Date().toISOString(), ...a));
  const state = openState(dir, { log });
  const tasks = opts.tasks ?? builtinTasks;
  const ctx = { log, networkInterfaces: os.networkInterfaces, ...opts.context };
  const backoff = { min: opts.reconnectMinMs ?? 1000, max: opts.reconnectMaxMs ?? 30_000 };
  const version = opts.version ?? AGENT_VERSION;
  // Đang chuẩn bị tự cập nhật: không nhận job mới.
  let draining = false;
  // Đồng hồ máy (thay được trong test). Độ lệch so với Master đo lúc nhận welcome: hạn job so theo giờ Master.
  const now = opts.now ?? Date.now;
  let clockOffsetMs = null;
  let helloSentAt = null;

  let ws = null;
  let stopped = false;
  let attempt = 0;
  let hbTimer = null;
  let reconnectTimer = null;
  let welcomed = false;
  let lastHintCode = null;

  const queue = [];
  const inFlight = new Set();
  // Chạy song song tối đa maxParallel job; hai job CÙNG loại không chạy chồng nhau (một app không mở hai lần được).
  const maxParallel = Math.max(1, opts.maxParallel ?? 4);
  const runningTypes = new Set();

  // Trạng thái tóm tắt cho dòng trạng thái (tiêu đề cửa sổ): báo qua opts.onStatus mỗi khi đổi.
  const summary = { name: null, version, conn: 'connecting', attempt: 0, closeCode: null, update: null, lastJob: null, health: null };
  const running = new Map(); // jobId -> loại việc đang chạy
  function emitStatus() {
    if (!opts.onStatus) return;
    try {
      opts.onStatus({ ...summary, running: [...running.values()], queued: queue.length });
    } catch {
      /* lỗi hiển thị không được làm hỏng agent */
    }
  }

  const send = (obj) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  };

  // ---------- Ứng dụng trên máy (PlayWin...): tìm ở nền, báo Master để hiện trên trang Agent ----------
  // Không chặn hello (Master chỉ chờ hello 10 giây): hello mang kết quả lần trước, tìm lại xong thì gửi tin 'apps'.
  let lastApps = null;
  const reportApps = (apps) => {
    if (!apps || typeof apps !== 'object') return;
    lastApps = apps;
    if (welcomed) send({ t: 'apps', apps });
  };
  ctx.onAppsFound = (apps) => reportApps({ ...lastApps, ...apps });
  let detecting = false;
  async function detectAppsInBackground() {
    if (!opts.detectApps || detecting) return;
    detecting = true;
    try {
      reportApps(await withTimeout(Promise.resolve(opts.detectApps()), opts.detectAppsTimeoutMs ?? 20_000));
    } catch (e) {
      log('Không tìm được ứng dụng trên máy:', e?.message ?? e);
    } finally {
      detecting = false;
    }
  }

  // ---------- Sức khỏe máy: kiểm ở nền sau khi nối, định kỳ, và sau mỗi job không thành công ----------
  // Chỉ gửi Master khi kết quả đổi (so mục + mức), hoặc đã 1 giờ chưa gửi.
  const healthOff = opts.health === false;
  const probeOpt = opts.healthProbe ? { probe: opts.healthProbe } : {};
  const healthDirs = [dir, ...(opts.installDir ? [opts.installDir] : [])];
  const healthEveryMs = opts.healthIntervalMs ?? 10 * 60_000;
  const HEALTH_RESEND_MS = 3600_000;
  let healthTimer = null;
  let healthRunning = false;
  let healthAgain = false;
  let lastHealth = null;
  let lastHealthSent = { key: null, at: 0 };
  async function runHealth() {
    if (healthOff || stopped) return;
    if (healthRunning) {
      healthAgain = true;
      return;
    }
    healthRunning = true;
    try {
      const h = await withTimeout(
        checkHealth({
          dirs: healthDirs,
          clockOffsetMs,
          apps: lastApps,
          capabilities: Object.keys(tasks),
          stateHealth: state.health(),
          crash: lastCrash(dir),
          now: now(),
          ...probeOpt,
        }),
        15_000,
      );
      lastHealth = h;
      const c = healthCounts(h);
      summary.health = c.errors || c.warns ? c : null;
      emitStatus();
      const key = healthKey(h);
      if (welcomed && (key !== lastHealthSent.key || Date.now() - lastHealthSent.at > HEALTH_RESEND_MS)) {
        if (send({ t: 'health', health: h })) lastHealthSent = { key, at: Date.now() };
      }
    } catch (e) {
      log('Không tự kiểm được sức khỏe máy:', e?.message ?? e);
    } finally {
      healthRunning = false;
      if (healthAgain) {
        healthAgain = false;
        runHealth();
      }
    }
  }

  // ---------- Kết nối ----------
  function connect() {
    if (stopped) return;
    const url = cfg.masterUrl.replace(/^http/i, 'ws').replace(/\/+$/, '') + '/agent';
    const sock = new WebSocket(url, { maxPayload: 1024 * 1024 });
    ws = sock;
    welcomed = false;
    if (summary.conn !== 'reconnecting') summary.conn = 'connecting';
    emitStatus();

    sock.on('open', () => {
      helloSentAt = Date.now();
      send({
        t: 'hello',
        v: PROTOCOL_VERSION,
        agentId: cfg.agentId,
        secret: cfg.secret,
        version,
        hostname: os.hostname(),
        platform: process.platform,
        capabilities: Object.keys(tasks),
        selfUpdate: !!updater?.enabled,
        ...(lastApps ? { apps: lastApps } : {}),
      });
    });
    sock.on('message', (raw) => onMessage(sock, raw));
    sock.on('error', (e) => log('Lỗi kết nối:', e.message));
    sock.on('close', (code) => {
      clearInterval(hbTimer);
      if (ws === sock) ws = null;
      welcomed = false;
      clearInterval(healthTimer);
      lastHealthSent = { key: null, at: 0 }; // nối lại thì gửi lại kết quả kiểm
      if (!stopped) {
        summary.conn = 'reconnecting';
        summary.closeCode = code;
        summary.attempt = attempt + 1;
        emitStatus();
        log(`Mất kết nối Master (mã ${code}), sẽ thử lại`);
        const hint = closeHint(code, opts.revokeHint);
        // Chỉ nhắc khi mã đổi, tránh lặp cùng một câu mỗi lần thử lại.
        if (hint && code !== lastHintCode) log(hint);
        lastHintCode = code;
        scheduleReconnect();
      }
    });
  }

  function scheduleReconnect() {
    const base = Math.min(backoff.max, backoff.min * 2 ** attempt);
    attempt += 1;
    reconnectTimer = setTimeout(connect, base / 2 + Math.random() * (base / 2));
  }

  function onMessage(sock, raw) {
    if (sock !== ws) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    switch (msg.t) {
      case 'welcome': {
        welcomed = true;
        attempt = 0;
        // serverTime: giờ Master lúc gửi welcome. So với thời điểm giữa hello và welcome để bớt sai số đường truyền.
        if (Number.isFinite(msg.serverTime)) {
          const halfTrip = helloSentAt ? (Date.now() - helloSentAt) / 2 : 0;
          clockOffsetMs = Math.round(msg.serverTime - (now() - halfTrip));
        }
        lastHintCode = null;
        log('Đã kết nối Master');
        summary.conn = 'connected';
        summary.closeCode = null;
        summary.attempt = 0;
        if (typeof msg.name === 'string' && msg.name) summary.name = msg.name.slice(0, 64);
        emitStatus();
        const hbMs = Number(msg.heartbeatMs) > 0 ? Number(msg.heartbeatMs) : 30_000;
        clearInterval(hbTimer);
        hbTimer = setInterval(() => send({ t: 'hb', ts: Date.now() }), hbMs);
        // Store-and-forward: gửi lại mọi kết quả Master chưa xác nhận.
        for (const r of state.pending()) send(r);
        opts.onConnected?.();
        // Agent sập lần trước: báo lý do một lần.
        const crash = pendingCrash(dir);
        if (crash && send({ t: 'crash', crash })) markCrashSent(dir);
        // Sau cùng, ở nền: tìm ứng dụng rồi tự kiểm sức khỏe (không làm chậm tín hiệu "đã nối" cho bộ giám sát).
        detectAppsInBackground().finally(runHealth);
        clearInterval(healthTimer);
        if (healthEveryMs > 0 && !healthOff) {
          healthTimer = setInterval(runHealth, healthEveryMs);
          healthTimer.unref?.();
        }
        break;
      }
      case 'update':
        if (updater) updater.handle(msg);
        break;
      case 'update_cancel':
        updater?.cancel(msg.version);
        break;
      case 'job':
        handleJob(msg);
        break;
      case 'result_ack':
        if (typeof msg.jobId === 'string') state.ack(msg.jobId);
        break;
      default:
        break;
    }
  }

  // ---------- Nhận và chạy job ----------
  function handleJob({ job, sig }) {
    if (!job || typeof job.id !== 'string') return;
    const reject = (error) => {
      log(`Từ chối job ${job.id.slice(0, 8)}: ${error}`);
      const now = Date.now();
      send({ t: 'result', jobId: job.id, status: 'fail', error, data: null, startedAt: now, finishedAt: now });
    };

    if (!verifyJob(job, sig, cfg.masterPublicKey)) return reject('bad_signature');
    if (job.agentId !== cfg.agentId) return reject('wrong_agent');

    const done = state.getDone(job.id);
    if (done) {
      send(done); // đã chạy rồi: chỉ gửi lại kết quả cũ, không chạy lại
      return;
    }
    if (inFlight.has(job.id)) return;
    // So theo giờ Master (giờ máy + độ lệch đo lúc nối): máy chỉnh sai giờ vẫn nhận đúng job còn hạn.
    if (now() + (clockOffsetMs ?? 0) > job.expiresAt + CLOCK_SKEW_GRACE_MS) {
      const skew = Math.abs(clockOffsetMs ?? 0) > CLOCK_SKEW_GRACE_MS ? ` (giờ máy lệch Master ~${Math.round(clockOffsetMs / 1000)} giây)` : '';
      return reject(`expired${skew}`);
    }
    if (draining) return reject('agent_updating');

    const task = tasks[job.type];
    if (!task) return reject('unsupported_task');
    const v = validateParams(job.type, job.params);
    if (!v.ok) return reject(`invalid_params: ${v.error}`);

    inFlight.add(job.id);
    queue.push({ job, task, params: v.params });
    schedule();
    emitStatus();
  }

  /** Lấy các job trong hàng đợi chạy được ngay: còn chỗ, và chưa có job cùng loại đang chạy. */
  function schedule() {
    for (let i = 0; i < queue.length && runningTypes.size < maxParallel; ) {
      const item = queue[i];
      if (runningTypes.has(item.job.type)) {
        i++;
        continue;
      }
      queue.splice(i, 1);
      runningTypes.add(item.job.type);
      runJob(item)
        .catch((e) => log(`Lỗi khi chạy job ${item.job.id.slice(0, 8)}: ${e?.message ?? e}`))
        .finally(() => {
          runningTypes.delete(item.job.type);
          running.delete(item.job.id);
          schedule();
        });
    }
  }

  async function runJob({ job, task, params }) {
    log(`Bắt đầu job ${job.id.slice(0, 8)} (${job.type})`);
    running.set(job.id, job.type);
    emitStatus();
    send({ t: 'ack', jobId: job.id });
    const startedAt = Date.now();
    let status;
    let data = null;
    let error = null;
    try {
      // Kiểm nhanh điều kiện máy trước khi chạy (ổ đầy, không ghi được, không có màn hình): thiếu thì "cần người", không mở gì.
      const bad = healthOff ? [] : await preflight({ dir, needsDesktop: !!task.needsDesktop, ...probeOpt });
      if (bad.length) {
        status = 'needs_human';
        data = { preflight: bad };
        error = bad.map((c) => c.msg).join(' ');
      } else {
        const r = await withTimeout(Promise.resolve(task.run(params, ctx)), task.timeoutMs ?? 60_000);
        const out = r && typeof r === 'object' && 'status' in r ? r : { status: 'ok', data: r };
        status = ['ok', 'fail', 'needs_human'].includes(out.status) ? out.status : 'fail';
        data = out.data ?? null;
        error = out.error ?? null;
      }
    } catch (e) {
      status = 'fail';
      error = e?.message ?? String(e);
    }
    const result = { t: 'result', jobId: job.id, status, data, error, startedAt, finishedAt: Date.now() };
    state.putResult(job.id, result); // ghi bền TRƯỚC khi gửi
    inFlight.delete(job.id);
    running.delete(job.id);
    log(`Job ${job.id.slice(0, 8)} (${job.type}) -> ${status}`);
    send(result);
    summary.lastJob = { type: job.type, status, at: result.finishedAt };
    emitStatus();
    // Job không thành công: kiểm lại máy, có thể lỗi do máy (đĩa, RAM, phiên Windows...).
    if (status !== 'ok') runHealth();
  }

  /** Chờ tới khi không còn job nào (đang chạy hoặc chờ chạy). Trả true nếu rảnh, false nếu hết thời gian. */
  async function waitIdle(maxMs) {
    const end = Date.now() + maxMs;
    while (inFlight.size > 0) {
      if (stopped || Date.now() > end) return inFlight.size === 0;
      await new Promise((r) => setTimeout(r, 200));
    }
    return true;
  }

  const updater = opts.createUpdater
    ? opts.createUpdater({
        cfg,
        version,
        log,
        // Ghi lại trạng thái cập nhật cho dòng trạng thái rồi mới gửi Master.
        send: (m) => {
          if (m?.t === 'update_status') {
            summary.update = ['draining', 'downloading', 'ready'].includes(m.state) ? { version: m.version, state: m.state } : null;
            emitStatus();
          }
          return send(m);
        },
        waitIdle,
        setDraining: (v) => {
          draining = !!v;
          if (!draining && summary.update?.state !== 'ready') {
            summary.update = null;
            emitStatus();
          }
        },
      })
    : null;

  return {
    start: connect,
    send,
    updater,
    stop() {
      stopped = true;
      clearInterval(hbTimer);
      clearInterval(healthTimer);
      clearTimeout(reconnectTimer);
      ws?.terminate();
    },
    get connected() {
      return welcomed;
    },
    /** Kết quả tự kiểm gần nhất (cho test). */
    get health() {
      return lastHealth;
    },
    /** Độ lệch giờ Master − giờ máy, ms (null khi chưa nối). */
    get clockOffsetMs() {
      return clockOffsetMs;
    },
  };
}
