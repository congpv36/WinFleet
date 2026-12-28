import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  CLOSE,
  PROTOCOL_VERSION,
  RELEASE_KIND,
  TASK_CATALOG,
  UPDATE_BUSY_STATES,
  compareVersions,
  generateKeyPair,
  isVersion,
  randomToken,
  safeEqualHex,
  sha256,
  signJob,
  signRelease,
  splitSecretParams,
  validateParams,
} from '@opshub/shared';
import { openDb } from './db.js';
import { DEFAULT_GRACE_MIN, MAX_GRACE_MIN, createSecretBox, masterClock, nextRun, validateRule } from './schedules.js';

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};
const NOT_BUILT_HTML = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>WinFleet Master</title>
<body><h1>Chưa build giao diện</h1><p>Chạy <code>npm run build:web</code> (hoặc <code>npm run master</code>, lệnh này tự build) rồi tải lại trang.</p></body></html>`;
const MAX_BODY = 100 * 1024;
const MAX_RELEASE = 64 * 1024 * 1024;
const UPDATE_FORMAT = 'opshub-agent-update';
const MAX_NOTE = 500;
const MAX_SCHEDULES = 200;
const cleanNote = (s) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NOTE);
const CSP = "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'";

class HttpError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}

const APP_SOURCES = ['config', 'registry', 'shortcut', 'running', 'folder'];
function cleanAppInfo(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  const one = (x) => ({
    path: cleanText(x?.path, 260) || null,
    source: APP_SOURCES.includes(x?.source) ? x.source : null,
    version: cleanText(x?.version, 32) || null,
  });
  return {
    ...one(a),
    others: (Array.isArray(a.others) ? a.others : []).slice(0, 5).map(one).filter((o) => o.path),
    error: a.path ? null : cleanText(a.error, 300) || null,
  };
}
const BROWSER_CHANNELS = ['msedge', 'chrome'];
function cleanBrowserInfo(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const one = (x) => ({
    channel: BROWSER_CHANNELS.includes(x?.channel) ? x.channel : null,
    path: cleanText(x?.path, 260) || null,
    version: cleanText(x?.version, 32) || null,
  });
  const main = one(b);
  return {
    ...main,
    source: ['config', 'auto'].includes(b.source) ? b.source : null,
    others: (Array.isArray(b.others) ? b.others : []).slice(0, 3).map(one).filter((o) => o.channel),
    error: main.channel ? null : cleanText(b.error, 300) || null,
  };
}
export function cleanApps(apps) {
  if (!apps || typeof apps !== 'object' || Array.isArray(apps)) return null;
  const out = {};
  const playwin = cleanAppInfo(apps.playwin);
  if (playwin) out.playwin = playwin;
  const browser = cleanBrowserInfo(apps.browser);
  if (browser) out.browser = browser;
  return Object.keys(out).length ? out : null;
}

const HEALTH_IDS = ['clock', 'disk', 'write', 'state', 'session', 'memory', 'os', 'playwin', 'browser', 'crash'];
const HEALTH_LEVELS = ['ok', 'warn', 'error'];
export function cleanHealth(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h) || !Array.isArray(h.checks)) return null;
  const seen = new Set();
  const checks = [];
  for (const c of h.checks.slice(0, 20)) {
    if (!c || !HEALTH_IDS.includes(c.id) || !HEALTH_LEVELS.includes(c.level) || seen.has(c.id)) continue;
    seen.add(c.id);
    checks.push({ id: c.id, level: c.level, value: cleanText(c.value, 64) || null, msg: cleanText(c.msg, 300) || null });
  }
  return { at: Number.isFinite(h.at) ? h.at : null, checks };
}
export function cleanCrash(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c) || !Number.isFinite(c.at)) return null;
  return {
    at: c.at,
    version: cleanText(c.version, 32) || null,
    kind: ['uncaughtException', 'unhandledRejection', 'launcher'].includes(c.kind) ? c.kind : null,
    message: cleanText(c.message, 300) || null,
    where: cleanText(c.where, 200) || null,
  };
}
const healthErrors = (h) => (h?.checks ?? []).filter((c) => c.level === 'error').map((c) => c.id);

const cleanText = (s, max = 64) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);

export function createMaster(opts = {}) {
  const cfg = {
    port: 8080,
    host: '0.0.0.0',
    dataDir: './data',
    heartbeatMs: 30_000,
    sweepMs: 10_000,
    scheduleTickMs: 1000,
    offlineAlertMs: 30 * 60_000,
    defaultJobTtlSec: 300,
    webDir: WEB_DIR,
    releaseKeep: 5,
    ...opts,
  };
  const releaseKeep = Number.isInteger(cfg.releaseKeep) && cfg.releaseKeep >= 1 ? cfg.releaseKeep : 5;
  const webDir = path.resolve(cfg.webDir);
  if (!cfg.adminToken) throw new Error('adminToken là bắt buộc');
  const log = opts.log ?? ((...a) => console.log(new Date().toISOString(), ...a));
  const adminHash = sha256(cfg.adminToken);
  const startedAt = Date.now();

  const db = openDb(cfg.dataDir);
  const st = {
    getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare(
      'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ),
    audit: db.prepare('INSERT INTO audit(ts, actor, action, detail) VALUES(?, ?, ?, ?)'),
    auditList: db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?'),

    tokenInsert: db.prepare(
      'INSERT INTO enroll_tokens(token_hash, label, created_at, expires_at) VALUES(?, ?, ?, ?)',
    ),
    tokenUse: db.prepare(
      'UPDATE enroll_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
    ),
    tokenGet: db.prepare('SELECT label, used_at, expires_at FROM enroll_tokens WHERE token_hash = ?'),
    agentNameTaken: db.prepare('SELECT 1 FROM agents WHERE revoked = 0 AND name = ? COLLATE NOCASE LIMIT 1'),

    agentInsert: db.prepare(
      `INSERT INTO agents(id, name, secret_hash, hostname, platform, version, capabilities, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    agentGet: db.prepare('SELECT * FROM agents WHERE id = ?'),
    agentList: db.prepare('SELECT * FROM agents ORDER BY created_at'),
    agentSeen: db.prepare(
      'UPDATE agents SET last_seen = ?, hostname = ?, platform = ?, version = ?, capabilities = ? WHERE id = ?',
    ),
    agentTouch: db.prepare('UPDATE agents SET last_seen = ? WHERE id = ?'),
    agentSetApps: db.prepare('UPDATE agents SET apps = ? WHERE id = ?'),
    agentSetHealth: db.prepare('UPDATE agents SET health = ? WHERE id = ?'),
    agentSetCrash: db.prepare('UPDATE agents SET last_crash = ? WHERE id = ?'),
    agentSetOfflineAlert: db.prepare('UPDATE agents SET offline_alert = ? WHERE id = ?'),
    agentOfflineCandidates: db.prepare(
      'SELECT id, name, last_seen FROM agents WHERE revoked = 0 AND offline_alert IS NULL AND last_seen IS NOT NULL AND last_seen < ?',
    ),
    agentRevoke: db.prepare('UPDATE agents SET revoked = 1 WHERE id = ?'),
    agentSetTarget: db.prepare(
      "UPDATE agents SET target_version = ?, update_state = 'pending', update_error = NULL, update_at = ? WHERE id = ?",
    ),
    agentUpdateState: db.prepare('UPDATE agents SET update_state = ?, update_error = ?, update_at = ? WHERE id = ?'),
    agentClearTarget: db.prepare(
      'UPDATE agents SET target_version = NULL, update_state = NULL, update_error = NULL, update_at = ? WHERE id = ?',
    ),
    relInsert: db.prepare('INSERT INTO releases(version, sha256, size, manifest, sig, created_at, note) VALUES(?, ?, ?, ?, ?, ?, ?)'),
    relSetNote: db.prepare('UPDATE releases SET note = ? WHERE version = ?'),
    relUsedVersions: db.prepare(
      `SELECT version AS v FROM agents WHERE revoked = 0 AND version IS NOT NULL
       UNION SELECT target_version FROM agents WHERE revoked = 0 AND target_version IS NOT NULL
         AND COALESCE(update_state, '') <> 'done'`,
    ),
    relGet: db.prepare('SELECT * FROM releases WHERE version = ?'),
    relList: db.prepare('SELECT * FROM releases ORDER BY created_at DESC'),
    relDelete: db.prepare('DELETE FROM releases WHERE version = ?'),
    relInUse: db.prepare(
      "SELECT COUNT(*) AS n FROM agents WHERE target_version = ? AND revoked = 0 AND COALESCE(update_state, '') NOT IN ('done', 'failed')",
    ),

    jobInsert: db.prepare(
      `INSERT INTO jobs(id, agent_id, type, params, status, created_at, created_by, expires_at, batch_id)
       VALUES(?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
    ),
    jobGet: db.prepare('SELECT j.*, b.name AS batch_name, b.schedule_id FROM jobs j LEFT JOIN batches b ON b.id = j.batch_id WHERE j.id = ?'),
    jobRecent: db.prepare(
      'SELECT j.*, b.name AS batch_name, b.schedule_id FROM jobs j LEFT JOIN batches b ON b.id = j.batch_id ORDER BY j.created_at DESC, j.rowid DESC LIMIT ?',
    ),
    jobActiveByAgent: db.prepare(
      `SELECT agent_id, COUNT(*) AS n FROM jobs WHERE status IN ('queued', 'sent', 'running') AND expires_at > ?
       GROUP BY agent_id`,
    ),
    jobClearFinished: db.prepare("DELETE FROM jobs WHERE status IN ('ok', 'fail', 'needs_human', 'expired')"),
    batchInsert: db.prepare('INSERT INTO batches(id, name, workflow_id, agent_id, created_at, schedule_id) VALUES(?, ?, ?, ?, ?, ?)'),
    batchClearEmpty: db.prepare('DELETE FROM batches WHERE id NOT IN (SELECT batch_id FROM jobs WHERE batch_id IS NOT NULL)'),
    schList: db.prepare('SELECT * FROM schedules ORDER BY next_run_at IS NULL, next_run_at, created_at DESC'),
    schGet: db.prepare('SELECT * FROM schedules WHERE id = ?'),
    schCount: db.prepare('SELECT COUNT(*) AS n FROM schedules'),
    schDue: db.prepare('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at <= ? ORDER BY next_run_at, created_at'),
    schUpcoming: db.prepare('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at > ?'),
    schSetNext: db.prepare('UPDATE schedules SET next_run_at = ? WHERE id = ?'),
    schByAgent: db.prepare('SELECT * FROM schedules WHERE agent_id = ? AND enabled = 1'),
    schInsert: db.prepare(
      `INSERT INTO schedules(id, name, agent_id, steps, secrets, rule, grace_min, next_run_at, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    schUpdate: db.prepare(
      `UPDATE schedules SET name = ?, agent_id = ?, steps = ?, secrets = ?, rule = ?, grace_min = ?, enabled = ?, pause_reason = ?,
       next_run_at = ?, updated_at = ? WHERE id = ?`,
    ),
    schSetEnabled: db.prepare('UPDATE schedules SET enabled = ?, pause_reason = ?, next_run_at = ?, updated_at = ? WHERE id = ?'),
    schAdvance: db.prepare(
      'UPDATE schedules SET enabled = ?, next_run_at = ?, last_due_at = ?, last_state = ?, last_reason = ?, last_batch_id = ? WHERE id = ?',
    ),
    schDelete: db.prepare('DELETE FROM schedules WHERE id = ?'),
    batchStatus: db.prepare('SELECT status, COUNT(*) AS n FROM jobs WHERE batch_id = ? GROUP BY status'),
    wfList: db.prepare('SELECT * FROM workflows ORDER BY name'),
    wfGet: db.prepare('SELECT * FROM workflows WHERE id = ?'),
    wfByName: db.prepare('SELECT * FROM workflows WHERE name = ?'),
    wfInsert: db.prepare('INSERT INTO workflows(id, name, steps, created_at, updated_at) VALUES(?, ?, ?, ?, ?)'),
    wfUpdate: db.prepare('UPDATE workflows SET name = ?, steps = ?, updated_at = ? WHERE id = ?'),
    wfDelete: db.prepare('DELETE FROM workflows WHERE id = ?'),
    jobPending: db.prepare(
      `SELECT * FROM jobs WHERE agent_id = ? AND status IN ('queued', 'sent', 'running') AND expires_at > ?
       ORDER BY created_at, rowid`,
    ),
    jobSent: db.prepare("UPDATE jobs SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'queued'"),
    jobRunning: db.prepare(
      "UPDATE jobs SET status = 'running', started_at = ? WHERE id = ? AND status IN ('queued', 'sent')",
    ),
    jobFinish: db.prepare(
      `UPDATE jobs SET status = ?, result = ?, error = ?, finished_at = ?, started_at = COALESCE(started_at, ?)
       WHERE id = ? AND status NOT IN ('ok', 'fail', 'needs_human')`,
    ),
    jobExpire: db.prepare(
      `UPDATE jobs SET status = 'expired', finished_at = ?
       WHERE status IN ('queued', 'sent', 'running') AND expires_at <= ?`,
    ),
  };

  const audit = (actor, action, detail) => st.audit.run(Date.now(), actor, action, JSON.stringify(detail ?? null));

  let keys;
  {
    const row = st.getMeta.get('signing_keys');
    if (row) keys = JSON.parse(row.value);
    else {
      keys = generateKeyPair();
      st.setMeta.run('signing_keys', JSON.stringify(keys));
      log('Đã tạo khóa ký job mới (Ed25519)');
    }
  }

  const conns = new Map();

  const jobSecrets = new Map();
  const secretBox = createSecretBox(cfg.dataDir);
  const LOST_SECRET = 'Master đã khởi động lại nên không còn mật khẩu của job này; hãy giao lại job';

  function jobPayload(row) {
    const needsSecret = (TASK_CATALOG[row.type]?.secretParams ?? []).length > 0;
    const secrets = jobSecrets.get(row.id);
    if (needsSecret && !secrets) return null;
    return {
      id: row.id,
      agentId: row.agent_id,
      type: row.type,
      params: { ...JSON.parse(row.params), ...secrets },
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  function sendJob(conn, row) {
    const job = jobPayload(row);
    if (!job) {
      const now = Date.now();
      if (st.jobFinish.run('fail', null, LOST_SECRET, now, now, row.id).changes) {
        audit('master', 'job.result', { jobId: row.id, status: 'fail', reason: 'lost_secret' });
        log(`Job ${row.id.slice(0, 8)} (${row.type}) -> fail (mất tham số bí mật)`);
      }
      return;
    }
    conn.ws.send(JSON.stringify({ t: 'job', job, sig: signJob(job, keys.privateKey) }));
    st.jobSent.run(Date.now(), row.id);
  }

  function dispatchPending(agentId) {
    const conn = conns.get(agentId);
    if (!conn) return;
    for (const row of st.jobPending.all(agentId, Date.now())) sendJob(conn, row);
  }

  const releasesDir = path.join(path.resolve(cfg.dataDir), 'releases');
  const releaseFile = (v) => path.join(releasesDir, `${v}.zip`);

  function maybeSendUpdate(agentId) {
    const conn = conns.get(agentId);
    const row = st.agentGet.get(agentId);
    if (!conn || !row || row.revoked || !row.target_version || row.update_state === 'failed') return false;
    const rel = st.relGet.get(row.target_version);
    if (!rel) return false;
    if (isVersion(row.version) && compareVersions(row.target_version, row.version) <= 0) return false;
    conn.ws.send(JSON.stringify({ t: 'update', release: JSON.parse(rel.manifest), sig: rel.sig }));
    return true;
  }

  function onAgentHello(agentId) {
    const row = st.agentGet.get(agentId);
    if (!row?.target_version) return;
    if (isVersion(row.version) && compareVersions(row.version, row.target_version) >= 0) {
      if (row.update_state !== 'done') {
        st.agentUpdateState.run('done', null, Date.now(), agentId);
        audit(`agent:${agentId}`, 'agent.updated', { version: row.version });
        log(`Agent ${row.name} đã lên bản ${row.version}`);
      }
      return;
    }
    if (['draining', 'downloading', 'ready'].includes(row.update_state)) st.agentUpdateState.run('pending', null, Date.now(), agentId);
    maybeSendUpdate(agentId);
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  wss.on('connection', (ws) => {
    let agentId = null;
    let conn = null;
    const helloTimer = setTimeout(() => ws.close(CLOSE.HELLO_TIMEOUT, 'hello timeout'), 10_000);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return ws.close(CLOSE.BAD_JSON, 'bad json');
      }
      if (!msg || typeof msg !== 'object') return ws.close(CLOSE.BAD_JSON, 'bad message');

      if (!agentId) {
        if (msg.t !== 'hello') return ws.close(CLOSE.HELLO_REQUIRED, 'hello required');
        const row = typeof msg.agentId === 'string' ? st.agentGet.get(msg.agentId) : null;
        const ok =
          row && typeof msg.secret === 'string' && safeEqualHex(sha256(msg.secret), row.secret_hash);
        if (!ok) {
          log('Agent xác thực sai:', cleanText(msg.agentId, 40));
          return ws.close(CLOSE.AUTH_FAILED, 'auth failed');
        }
        if (row.revoked) return ws.close(CLOSE.REVOKED, 'revoked');

        clearTimeout(helloTimer);
        agentId = row.id;
        const old = conns.get(agentId);
        if (old) old.ws.close(CLOSE.REPLACED, 'replaced');
        conn = { ws, lastMsg: Date.now(), selfUpdate: msg.selfUpdate === true };
        conns.set(agentId, conn);

        const caps = Array.isArray(msg.capabilities)
          ? msg.capabilities.filter((c) => typeof c === 'string' && c in TASK_CATALOG)
          : [];
        st.agentSeen.run(
          Date.now(),
          cleanText(msg.hostname, 128),
          cleanText(msg.platform, 32),
          cleanText(msg.version, 32),
          JSON.stringify(caps),
          agentId,
        );
        const apps = cleanApps(msg.apps);
        if (apps) saveApps(agentId, apps);
        st.agentSetOfflineAlert.run(null, agentId);
        audit(`agent:${agentId}`, 'agent.connect', { version: cleanText(msg.version, 32) });
        ws.send(
          JSON.stringify({ t: 'welcome', v: PROTOCOL_VERSION, serverTime: Date.now(), heartbeatMs: cfg.heartbeatMs, name: row.name }),
        );
        dispatchPending(agentId);
        onAgentHello(agentId);
        return;
      }

      conn.lastMsg = Date.now();
      switch (msg.t) {
        case 'hb':
          st.agentTouch.run(Date.now(), agentId);
          break;
        case 'ack':
          if (typeof msg.jobId === 'string') {
            const row = st.jobGet.get(msg.jobId);
            if (row && row.agent_id === agentId) st.jobRunning.run(Date.now(), msg.jobId);
          }
          break;
        case 'result': {
          if (typeof msg.jobId !== 'string') break;
          const row = st.jobGet.get(msg.jobId);
          if (row && row.agent_id === agentId && ['ok', 'fail', 'needs_human'].includes(msg.status)) {
            const r = st.jobFinish.run(
              msg.status,
              JSON.stringify(msg.data ?? null),
              msg.error ? cleanText(msg.error, 500) : null,
              Date.now(),
              Number.isFinite(msg.startedAt) ? msg.startedAt : Date.now(),
              msg.jobId,
            );
            if (r.changes) {
              jobSecrets.delete(msg.jobId);
              audit(`agent:${agentId}`, 'job.result', { jobId: msg.jobId, status: msg.status });
              log(`Job ${msg.jobId.slice(0, 8)} (${row.type}) -> ${msg.status}`);
            }
          }
          ws.send(JSON.stringify({ t: 'result_ack', jobId: msg.jobId }));
          break;
        }
        case 'update_status': {
          const row = st.agentGet.get(agentId);
          const allowed = ['draining', 'downloading', 'ready', 'failed'];
          if (!row?.target_version || msg.version !== row.target_version || !allowed.includes(msg.state)) break;
          if (row.update_state === 'done') break;
          if (row.update_state === 'failed' && msg.state === 'failed') break;
          const error = msg.state === 'failed' ? cleanText(msg.error, 300) || 'Không rõ lỗi' : null;
          st.agentUpdateState.run(msg.state, error, Date.now(), agentId);
          if (msg.state === 'failed' || msg.state === 'ready') {
            audit(`agent:${agentId}`, `agent.update_${msg.state}`, { version: msg.version, error });
            log(`Agent ${row.name}: cập nhật ${msg.version} -> ${msg.state}${error ? ` (${error})` : ''}`);
          }
          break;
        }
        case 'apps': {
          const apps = cleanApps(msg.apps);
          if (apps) saveApps(agentId, apps);
          break;
        }
        case 'health': {
          const h = cleanHealth(msg.health);
          if (!h) break;
          const row = st.agentGet.get(agentId);
          let old = null;
          try {
            old = row?.health ? JSON.parse(row.health) : null;
          } catch {
            old = null;
          }
          st.agentSetHealth.run(JSON.stringify(h), agentId);
          const before = healthErrors(old);
          const now = healthErrors(h);
          if (now.length && now.join() !== before.join()) {
            const errors = h.checks.filter((c) => c.level === 'error').map((c) => ({ id: c.id, value: c.value, msg: c.msg }));
            audit(`agent:${agentId}`, 'agent.health_error', { errors });
            log(`Agent ${row?.name}: máy có lỗi ${now.join(', ')}`);
          } else if (!now.length && before.length) {
            audit(`agent:${agentId}`, 'agent.health_ok', { fixed: before });
          }
          break;
        }
        case 'crash': {
          const c = cleanCrash(msg.crash);
          if (!c) break;
          const row = st.agentGet.get(agentId);
          let old = null;
          try {
            old = row?.last_crash ? JSON.parse(row.last_crash) : null;
          } catch {
            old = null;
          }
          if (old?.at === c.at) break;
          st.agentSetCrash.run(JSON.stringify(c), agentId);
          audit(`agent:${agentId}`, 'agent.crash', c);
          log(`Agent ${row?.name} đã sập lúc ${new Date(c.at).toLocaleString('vi-VN')}: ${c.message}`);
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      if (agentId && conns.get(agentId)?.ws === ws) {
        conns.delete(agentId);
        audit(`agent:${agentId}`, 'agent.disconnect', null);
      }
    });
    ws.on('error', () => {});
  });

  async function readJson(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw new HttpError(413, 'too_large', 'Nội dung quá lớn');
      chunks.push(c);
    }
    if (size === 0) return {};
    try {
      const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new Error();
      return v;
    } catch {
      throw new HttpError(400, 'bad_json', 'JSON không hợp lệ');
    }
  }

  async function readRaw(req, max) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > max) throw new HttpError(413, 'too_large', 'File quá lớn');
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  function parseUpdateFile(buf) {
    const nl = buf.subarray(0, 4096).indexOf(0x0a);
    let header;
    try {
      if (nl < 0) throw new Error();
      header = JSON.parse(buf.subarray(0, nl).toString('utf8'));
    } catch {
      throw new HttpError(400, 'bad_update_file', 'Không phải file cập nhật agent (.update) hợp lệ');
    }
    if (header?.format !== UPDATE_FORMAT || !isVersion(header.version)) {
      throw new HttpError(400, 'bad_update_file', 'File cập nhật thiếu thông tin phiên bản hợp lệ');
    }
    const zip = buf.subarray(nl + 1);
    if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) {
      throw new HttpError(400, 'bad_update_file', 'Phần nội dung của file cập nhật không phải zip');
    }
    return { header, zip };
  }

  const sendJson = (res, status, body) => {
    const data = JSON.stringify(body);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  };

  function requireAdmin(req) {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token || !safeEqualHex(sha256(token), adminHash)) {
      throw new HttpError(401, 'unauthorized', 'Sai hoặc thiếu admin token');
    }
  }

  function saveApps(agentId, apps) {
    const row = st.agentGet.get(agentId);
    let old = {};
    try {
      old = row?.apps ? JSON.parse(row.apps) : {};
    } catch {
      old = {};
    }
    st.agentSetApps.run(JSON.stringify({ ...old, ...apps }), agentId);
  }

  const activeJobsMap = () => new Map(st.jobActiveByAgent.all(Date.now()).map((r) => [r.agent_id, r.n]));

  const agentView = (row, active = activeJobsMap()) => ({
    id: row.id,
    name: row.name,
    hostname: row.hostname,
    platform: row.platform,
    version: row.version,
    capabilities: JSON.parse(row.capabilities),
    online: conns.has(row.id),
    lastSeen: row.last_seen,
    createdAt: row.created_at,
    revoked: !!row.revoked,
    activeJobs: active.get(row.id) ?? 0,
    idle: conns.has(row.id) && !row.revoked && !(active.get(row.id) ?? 0) && !UPDATE_BUSY_STATES.includes(row.update_state),
    selfUpdate: conns.has(row.id) ? conns.get(row.id).selfUpdate : null,
    targetVersion: row.target_version ?? null,
    updateState: row.update_state ?? null,
    updateError: row.update_error ?? null,
    updateAt: row.update_at ?? null,
    playwin: (row.apps ? JSON.parse(row.apps).playwin : null) ?? null,
    browser: (row.apps ? JSON.parse(row.apps).browser : null) ?? null,
    health: row.health ? JSON.parse(row.health) : null,
    lastCrash: row.last_crash ? JSON.parse(row.last_crash) : null,
  });

  const releaseView = (row) => ({
    version: row.version,
    sha256: row.sha256,
    size: row.size,
    createdAt: row.created_at,
    builtAt: JSON.parse(row.manifest).createdAt ?? null,
    note: row.note ?? '',
  });

  function pruneReleases() {
    const used = new Set(st.relUsedVersions.all().map((r) => r.v));
    const all = st.relList.all().map((r) => r.version).sort(compareVersions).reverse();
    const removed = [];
    for (const v of all.slice(releaseKeep)) {
      if (used.has(v)) continue;
      st.relDelete.run(v);
      fs.rmSync(releaseFile(v), { force: true });
      removed.push(v);
    }
    if (removed.length) {
      audit('system', 'release.prune', { versions: removed, keep: releaseKeep });
      log(`Tự xóa bản agent cũ: ${removed.join(', ')} (giữ ${releaseKeep} bản mới nhất + bản agent còn dùng)`);
    }
    return removed;
  }

  const workflowView = (row) => ({ id: row.id, name: row.name, steps: JSON.parse(row.steps), createdAt: row.created_at, updatedAt: row.updated_at });

  function validateSteps(steps, { withSecrets }) {
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 10) {
      throw new HttpError(400, 'invalid_steps', 'Cần 1-10 việc');
    }
    return steps.map((step, i) => {
      const type = step?.type;
      const task = TASK_CATALOG[type];
      if (!task) throw new HttpError(400, 'invalid_steps', `Việc ${i + 1}: loại tác vụ không được hỗ trợ`);
      const params = { ...(step.params && typeof step.params === 'object' && !Array.isArray(step.params) ? step.params : {}) };
      if (!withSecrets) for (const n of task.secretParams ?? []) params[n] = 'tam-thoi';
      const v = validateParams(type, params);
      if (!v.ok) throw new HttpError(400, 'invalid_steps', `Việc ${i + 1} (${task.title}): ${v.error}`);
      if (withSecrets) return { type, params: v.params };
      const { publicParams } = splitSecretParams(type, v.params);
      for (const n of task.secretParams ?? []) delete publicParams[n];
      return { type, params: publicParams };
    });
  }

  function insertJob(agent, type, params, { ttlSec = cfg.defaultJobTtlSec, batchId = null, actor = 'admin' } = {}) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const { publicParams, secrets } = splitSecretParams(type, params);
    if (Object.keys(secrets).length) jobSecrets.set(id, secrets);
    st.jobInsert.run(id, agent.id, type, JSON.stringify(publicParams), now, actor, now + ttlSec * 1000, batchId);
    audit(actor, 'job.create', { jobId: id, agentId: agent.id, type, batchId });
    return id;
  }

  function sendNewJob(agentId, id) {
    const conn = conns.get(agentId);
    if (conn) sendJob(conn, st.jobGet.get(id));
  }

  function createJob(agent, type, params, options) {
    const id = insertJob(agent, type, params, options);
    sendNewJob(agent.id, id);
    return id;
  }

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function requireAgent(agentId) {
    const agent = typeof agentId === 'string' ? st.agentGet.get(agentId) : null;
    if (!agent) throw new HttpError(404, 'agent_not_found', 'Không tìm thấy agent');
    if (agent.revoked) throw new HttpError(409, 'agent_revoked', 'Agent đã bị thu hồi');
    return agent;
  }

  function capabilityError(agent, steps) {
    const caps = JSON.parse(agent.capabilities);
    const missing = [...new Set(steps.map((x) => x.type).filter((t) => !caps.includes(t)))];
    return missing.length ? new HttpError(409, 'unsupported_by_agent', `Agent chưa hỗ trợ: ${missing.map((t) => TASK_CATALOG[t]?.title ?? t).join(', ')}`) : null;
  }

  function readyError(agent, steps) {
    if (!conns.has(agent.id)) return new HttpError(409, 'agent_offline', 'Agent đang offline');
    if (activeJobsMap().get(agent.id)) return new HttpError(409, 'agent_busy', 'Agent đang bận, chờ xong việc hiện tại');
    if (UPDATE_BUSY_STATES.includes(agent.update_state)) return new HttpError(409, 'agent_updating', 'Agent đang cập nhật phiên bản mới');
    return capabilityError(agent, steps);
  }

  function createBatch(agent, name, steps, { workflowId = null, scheduleId = null, actor = 'admin', withInsert } = {}) {
    const batchId = crypto.randomUUID();
    const jobIds = transaction(() => {
      st.batchInsert.run(batchId, name, workflowId, agent.id, Date.now(), scheduleId);
      audit(actor, 'batch.create', { batchId, agentId: agent.id, name, steps: steps.map((x) => x.type) });
      withInsert?.(batchId);
      return steps.map((x) => insertJob(agent, x.type, x.params, { batchId, actor }));
    });
    for (const id of jobIds) sendNewJob(agent.id, id);
    return { batchId, jobIds };
  }

  function scheduleView(row, now = Date.now()) {
    const steps = JSON.parse(row.steps);
    const agent = st.agentGet.get(row.agent_id);
    const waiting = !!row.enabled && row.next_run_at !== null && row.next_run_at <= now;
    return {
      id: row.id,
      name: row.name,
      agentId: row.agent_id,
      steps,
      rule: JSON.parse(row.rule),
      graceMin: row.grace_min,
      enabled: !!row.enabled,
      pauseReason: row.pause_reason,
      nextRunAt: row.next_run_at,
      waitingFor: waiting ? (readyError(agent, steps)?.code ?? null) : null,
      waiting,
      last: row.last_state
        ? {
            dueAt: row.last_due_at,
            state: row.last_state,
            reason: row.last_reason,
            batchId: row.last_batch_id,
            jobs: row.last_batch_id ? Object.fromEntries(st.batchStatus.all(row.last_batch_id).map((r) => [r.status, r.n])) : {},
          }
        : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function readScheduleSteps(steps, old) {
    let oldSteps = [];
    let oldSecrets = [];
    if (old && Array.isArray(steps) && steps.some((x) => Number.isInteger(x?.secretFrom))) {
      oldSteps = JSON.parse(old.steps);
      try {
        oldSecrets = old.secrets ? secretBox.open(old.id, old.secrets) : [];
      } catch {
        throw new HttpError(409, 'schedule_secret_lost', 'Không đọc được mật khẩu đã lưu, hãy nhập lại mật khẩu');
      }
    }
    const filled = Array.isArray(steps)
      ? steps.map((x) => {
          const from = Number.isInteger(x?.secretFrom) ? oldSteps[x.secretFrom] : null;
          const same = from && from.type === x.type && from.params.username === String(x.params?.username ?? '').trim();
          return same ? { type: x.type, params: { ...oldSecrets[x.secretFrom], ...x.params } } : x;
        })
      : steps;
    const full = validateSteps(filled, { withSecrets: true });
    const publicSteps = [];
    const secrets = [];
    for (const x of full) {
      const split = splitSecretParams(x.type, x.params);
      for (const n of Object.keys(split.secrets)) delete split.publicParams[n];
      publicSteps.push({ type: x.type, params: split.publicParams });
      secrets.push(split.secrets);
    }
    return { publicSteps, secrets: secrets.some((s) => Object.keys(s).length) ? secrets : null };
  }

  function scheduleSteps(row) {
    const secrets = row.secrets ? secretBox.open(row.id, row.secrets) : [];
    return JSON.parse(row.steps).map((x, i) => ({ type: x.type, params: { ...x.params, ...secrets[i] } }));
  }

  function autoPause(row, reason) {
    st.schSetEnabled.run(0, reason, null, Date.now(), row.id);
    audit('master', 'schedule.auto_pause', { scheduleId: row.id, name: row.name, agentId: row.agent_id, reason });
    log(`Lịch "${row.name}" tự tạm dừng: ${reason}`);
  }

  function runSchedule(row, { dueAt, manual = false }) {
    const agent = requireAgent(row.agent_id);
    const blocked = readyError(agent, JSON.parse(row.steps));
    if (blocked) throw blocked;
    let steps;
    try {
      steps = scheduleSteps(row);
    } catch {
      autoPause(row, 'secret_unreadable');
      throw new HttpError(409, 'schedule_secret_lost', 'Không đọc được mật khẩu đã lưu, hãy sửa lịch và nhập lại mật khẩu');
    }
    const next = manual ? row.next_run_at : nextRun(JSON.parse(row.rule), Date.now());
    const enabled = manual ? row.enabled : next === null ? 0 : 1;
    return createBatch(agent, row.name, steps, {
      scheduleId: row.id,
      actor: manual ? 'admin' : 'schedule',
      withInsert: (batchId) => st.schAdvance.run(enabled, next, dueAt, 'sent', null, batchId, row.id),
    });
  }

  function handleDue(row, now) {
    const agent = st.agentGet.get(row.agent_id);
    if (agent.revoked) return autoPause(row, 'agent_revoked');
    const graceMs = row.grace_min * 60_000;
    const blocked = readyError(agent, JSON.parse(row.steps));
    if (now - row.next_run_at > graceMs) {
      const next = nextRun(JSON.parse(row.rule), Math.max(row.next_run_at, now - graceMs - 1));
      const reason = startedAt > row.next_run_at + graceMs ? 'master_off' : (blocked?.code ?? 'master_off');
      st.schAdvance.run(next === null ? 0 : 1, next, row.next_run_at, 'missed', reason, null, row.id);
      audit('master', 'schedule.missed', { scheduleId: row.id, name: row.name, agentId: row.agent_id, at: row.next_run_at, reason });
      log(`Lịch "${row.name}" bị lỡ (${reason})`);
      return;
    }
    if (blocked) return;
    runSchedule(row, { dueAt: row.next_run_at });
    log(`Lịch "${row.name}" đã giao việc cho ${agent.name}`);
  }

  function realignSchedules() {
    const now = Date.now();
    for (const row of st.schUpcoming.all(now)) {
      const next = nextRun(JSON.parse(row.rule), now);
      if (next === row.next_run_at) continue;
      if (next === null) {
        st.schAdvance.run(0, null, row.next_run_at, 'missed', 'clock_changed', null, row.id);
        audit('master', 'schedule.missed', { scheduleId: row.id, name: row.name, agentId: row.agent_id, reason: 'clock_changed' });
      } else st.schSetNext.run(next, row.id);
      log(`Lịch "${row.name}" tính lại theo giờ máy Master`);
    }
  }

  function tickSchedules() {
    const now = Date.now();
    for (const row of st.schDue.all(now)) {
      try {
        handleDue(row, now);
      } catch (e) {
        log(`Lịch "${row.name}" lỗi: ${e?.message ?? e}`);
      }
    }
  }

  const jobView = (row) => ({
    id: row.id,
    agentId: row.agent_id,
    type: row.type,
    params: JSON.parse(row.params),
    status: row.status,
    result: row.result ? JSON.parse(row.result) : null,
    error: row.error,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    sentAt: row.sent_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    batchId: row.batch_id ?? null,
    batchName: row.batch_name ?? null,
    scheduleId: row.schedule_id ?? null,
  });

  async function handleApi(req, res, url) {
    const { pathname } = url;
    const method = req.method;

    if (method === 'GET' && pathname === '/api/health') return sendJson(res, 200, { ok: true });

    if (method === 'GET' && pathname === '/api/dev-login') {
      if (!cfg.devAutoLogin) throw new HttpError(404, 'not_found', 'Không tìm thấy');
      const ip = req.socket.remoteAddress ?? '';
      const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
      const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
      if (!loopback || !['localhost', '127.0.0.1', '[::1]'].includes(host)) {
        throw new HttpError(403, 'forbidden', 'Tự đăng nhập chỉ dùng được trên chính máy Master (localhost)');
      }
      return sendJson(res, 200, { token: cfg.adminToken });
    }

    if (method === 'POST' && pathname === '/api/enroll') {
      const body = await readJson(req);
      if (typeof body.token !== 'string' || body.token.length < 16) {
        throw new HttpError(400, 'bad_request', 'Mã enroll sai (thiếu hoặc quá ngắn)');
      }
      const tokenHash = sha256(body.token);
      const tok = st.tokenGet.get(tokenHash);
      if (!tok || tok.used_at || tok.expires_at <= Date.now()) {
        throw new HttpError(401, 'invalid_token', 'Mã enroll sai, đã dùng hoặc hết hạn');
      }
      const label = cleanText(tok.label);
      if (label && st.agentNameTaken.get(label)) {
        throw new HttpError(409, 'agent_name_taken', `Đã có agent tên "${label}". Tạo mã mới với tên khác trên Master.`);
      }
      const used = st.tokenUse.run(Date.now(), tokenHash, Date.now());
      if (used.changes !== 1) throw new HttpError(401, 'invalid_token', 'Mã enroll sai, đã dùng hoặc hết hạn');
      const id = crypto.randomUUID();
      const secret = randomToken(32);
      const caps = Array.isArray(body.capabilities)
        ? body.capabilities.filter((c) => typeof c === 'string' && c in TASK_CATALOG)
        : [];
      const name = label || cleanText(body.name) || cleanText(body.hostname) || id.slice(0, 8);
      st.agentInsert.run(
        id,
        name,
        sha256(secret),
        cleanText(body.hostname, 128),
        cleanText(body.platform, 32),
        cleanText(body.version, 32),
        JSON.stringify(caps),
        Date.now(),
      );
      audit('enroll', 'agent.enroll', { agentId: id, name });
      log(`Agent mới: ${name} (${id.slice(0, 8)})`);
      return sendJson(res, 201, {
        agentId: id,
        secret,
        masterPublicKey: keys.publicKey,
        protocol: PROTOCOL_VERSION,
        name,
      });
    }

    const dlMatch = pathname.match(/^\/api\/agent\/releases\/([0-9.]{5,20})$/);
    if (method === 'GET' && dlMatch) {
      const id = req.headers['x-agent-id'];
      const secret = req.headers['x-agent-secret'];
      const row = typeof id === 'string' ? st.agentGet.get(id) : null;
      if (!row || typeof secret !== 'string' || !safeEqualHex(sha256(secret), row.secret_hash) || row.revoked) {
        throw new HttpError(401, 'unauthorized', 'Agent xác thực sai');
      }
      if (row.target_version !== dlMatch[1]) throw new HttpError(403, 'not_target', 'Bản này không được chỉ định cho agent');
      const rel = st.relGet.get(dlMatch[1]);
      if (!rel || !fs.existsSync(releaseFile(rel.version))) throw new HttpError(404, 'release_not_found', 'Không có bản phát hành này');
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': rel.size, 'cache-control': 'no-store' });
      fs.createReadStream(releaseFile(rel.version)).pipe(res);
      return;
    }

    requireAdmin(req);

    if (method === 'POST' && pathname === '/api/enroll-tokens') {
      const body = await readJson(req);
      const ttlMin = Number.isInteger(body.ttlMin) && body.ttlMin >= 1 && body.ttlMin <= 1440 ? body.ttlMin : 15;
      const name = cleanText(body.name ?? body.label);
      if (!name) throw new HttpError(400, 'invalid_agent_name', 'Cần đặt tên agent (1-64 ký tự)');
      if (st.agentNameTaken.get(name)) throw new HttpError(409, 'agent_name_taken', `Đã có agent tên "${name}"`);
      const token = randomToken(24);
      const expiresAt = Date.now() + ttlMin * 60_000;
      st.tokenInsert.run(sha256(token), name, Date.now(), expiresAt);
      audit('admin', 'enroll_token.create', { label: name, ttlMin });
      return sendJson(res, 201, { token, expiresAt, name });
    }

    if (method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, {
        serverTime: Date.now(),
        clock: masterClock(),
        agents: (() => {
          const active = activeJobsMap();
          return st.agentList.all().map((r) => agentView(r, active));
        })(),
        jobs: st.jobRecent.all(100).map(jobView),
        workflows: st.wfList.all().map(workflowView),
        schedules: st.schList.all().map((r) => scheduleView(r)),
        releases: st.relList.all().map(releaseView),
        releaseKeep,
        tasks: Object.fromEntries(
          Object.entries(TASK_CATALOG).map(([k, v]) => [k, { title: v.title, readOnly: v.readOnly, secretParams: v.secretParams ?? [] }]),
        ),
      });
    }

    if (method === 'POST' && pathname === '/api/jobs') {
      const body = await readJson(req);
      const agent = typeof body.agentId === 'string' ? st.agentGet.get(body.agentId) : null;
      if (!agent) throw new HttpError(404, 'agent_not_found', 'Không tìm thấy agent');
      if (agent.revoked) throw new HttpError(409, 'agent_revoked', 'Agent đã bị thu hồi');
      const v = validateParams(body.type, body.params);
      if (!v.ok) throw new HttpError(400, 'invalid_job', v.error);
      if (!JSON.parse(agent.capabilities).includes(body.type)) {
        throw new HttpError(409, 'unsupported_by_agent', 'Agent chưa hỗ trợ loại tác vụ này');
      }
      const ttl =
        Number.isInteger(body.ttlSec) && body.ttlSec >= 1 && body.ttlSec <= 86400 ? body.ttlSec : cfg.defaultJobTtlSec;
      const id = createJob(agent, body.type, v.params, { ttlSec: ttl });
      return sendJson(res, 201, jobView(st.jobGet.get(id)));
    }

    if (method === 'POST' && pathname === '/api/batches') {
      const body = await readJson(req);
      const agent = requireAgent(body.agentId);
      const notReady = readyError(agent, []);
      if (notReady) throw notReady;
      const steps = validateSteps(body.steps, { withSecrets: true });
      const missing = capabilityError(agent, steps);
      if (missing) throw missing;
      const wf = typeof body.workflowId === 'string' ? st.wfGet.get(body.workflowId) : null;
      const name = cleanText(body.name, 60) || wf?.name || `Đợt ${new Date().toLocaleString('vi-VN')}`;
      const { batchId, jobIds } = createBatch(agent, name, steps, { workflowId: wf?.id ?? null });
      return sendJson(res, 201, { batchId, name, jobs: jobIds.map((id) => jobView(st.jobGet.get(id))) });
    }

    const schMatch = pathname.match(/^\/api\/schedules\/([0-9a-f-]{36})(?:\/(pause|resume|run))?$/);
    const schOld = schMatch ? st.schGet.get(schMatch[1]) : null;
    if (schMatch && !schOld) throw new HttpError(404, 'schedule_not_found', 'Không tìm thấy lịch');
    if ((method === 'POST' && pathname === '/api/schedules') || (method === 'PUT' && schMatch && !schMatch[2])) {
      const body = await readJson(req);
      const now = Date.now();
      if (!schOld && st.schCount.get().n >= MAX_SCHEDULES) throw new HttpError(409, 'too_many_schedules', `Tối đa ${MAX_SCHEDULES} lịch`);
      const name = cleanText(body.name, 60);
      if (!name) throw new HttpError(400, 'invalid_schedule_name', 'Tên lịch cần 1-60 ký tự');
      const agent = requireAgent(body.agentId);
      const { publicSteps, secrets } = readScheduleSteps(body.steps, schOld);
      const missing = capabilityError(agent, publicSteps);
      if (missing) throw missing;
      const v = validateRule(body.rule);
      if (!v.ok) throw new HttpError(400, 'invalid_schedule', v.error);
      const graceMin = body.graceMin ?? DEFAULT_GRACE_MIN;
      if (!Number.isInteger(graceMin) || graceMin < 1 || graceMin > MAX_GRACE_MIN) {
        throw new HttpError(400, 'invalid_grace', `Thời gian chờ phải từ 1 đến ${MAX_GRACE_MIN} phút`);
      }
      const next = nextRun(v.rule, now);
      if (next === null) throw new HttpError(400, 'schedule_past', 'Thời điểm chạy đã qua, chọn thời điểm khác');
      const id = schOld?.id ?? crypto.randomUUID();
      const sealed = secrets ? secretBox.seal(id, secrets) : null;
      const data = [name, agent.id, JSON.stringify(publicSteps), sealed, JSON.stringify(v.rule), graceMin];
      if (schOld) {
        const paused = schOld.pause_reason === 'user';
        st.schUpdate.run(...data, paused ? 0 : 1, paused ? 'user' : null, paused ? null : next, now, id);
      } else st.schInsert.run(id, ...data, next, now, now);
      audit('admin', schOld ? 'schedule.update' : 'schedule.create', { scheduleId: id, name, agentId: agent.id, steps: publicSteps.map((x) => x.type) });
      return sendJson(res, schOld ? 200 : 201, scheduleView(st.schGet.get(id)));
    }
    if (method === 'DELETE' && schMatch && !schMatch[2]) {
      st.schDelete.run(schOld.id);
      audit('admin', 'schedule.delete', { scheduleId: schOld.id, name: schOld.name });
      return sendJson(res, 200, { ok: true });
    }
    if (method === 'POST' && schMatch?.[2]) {
      const act = schMatch[2];
      if (act === 'run') {
        const { batchId, jobIds } = runSchedule(schOld, { dueAt: Date.now(), manual: true });
        audit('admin', 'schedule.run', { scheduleId: schOld.id, name: schOld.name, batchId });
        return sendJson(res, 201, { batchId, name: schOld.name, jobs: jobIds.map((id) => jobView(st.jobGet.get(id))) });
      }
      if (act === 'pause') {
        if (!schOld.enabled) throw new HttpError(409, 'schedule_not_active', 'Lịch không còn hoạt động');
        st.schSetEnabled.run(0, 'user', null, Date.now(), schOld.id);
      } else {
        requireAgent(schOld.agent_id);
        const next = nextRun(JSON.parse(schOld.rule), Date.now());
        if (next === null) throw new HttpError(400, 'schedule_past', 'Thời điểm chạy đã qua, chọn thời điểm khác');
        if (!schOld.enabled) st.schSetEnabled.run(1, null, next, Date.now(), schOld.id);
      }
      audit('admin', `schedule.${act}`, { scheduleId: schOld.id, name: schOld.name });
      return sendJson(res, 200, scheduleView(st.schGet.get(schOld.id)));
    }

    if (method === 'POST' && pathname === '/api/jobs/clear') {
      const r = st.jobClearFinished.run();
      st.batchClearEmpty.run();
      audit('admin', 'jobs.clear', { deleted: Number(r.changes) });
      return sendJson(res, 200, { deleted: Number(r.changes) });
    }

    if (method === 'GET' && pathname === '/api/workflows') {
      return sendJson(res, 200, st.wfList.all().map(workflowView));
    }
    const wfMatch = pathname.match(/^\/api\/workflows\/([0-9a-f-]{36})$/);
    if ((method === 'POST' && pathname === '/api/workflows') || (method === 'PUT' && wfMatch)) {
      const body = await readJson(req);
      const name = cleanText(body.name, 60);
      if (!name) throw new HttpError(400, 'invalid_name', 'Tên mẫu cần 1-60 ký tự');
      const steps = JSON.stringify(validateSteps(body.steps, { withSecrets: false }));
      const same = st.wfByName.get(name);
      const now = Date.now();
      if (method === 'POST') {
        if (same) throw new HttpError(409, 'name_taken', 'Đã có mẫu cùng tên');
        const id = crypto.randomUUID();
        st.wfInsert.run(id, name, steps, now, now);
        audit('admin', 'workflow.create', { id, name });
        return sendJson(res, 201, workflowView(st.wfGet.get(id)));
      }
      if (!st.wfGet.get(wfMatch[1])) throw new HttpError(404, 'workflow_not_found', 'Không tìm thấy mẫu');
      if (same && same.id !== wfMatch[1]) throw new HttpError(409, 'name_taken', 'Đã có mẫu cùng tên');
      st.wfUpdate.run(name, steps, now, wfMatch[1]);
      audit('admin', 'workflow.update', { id: wfMatch[1], name });
      return sendJson(res, 200, workflowView(st.wfGet.get(wfMatch[1])));
    }
    if (method === 'DELETE' && wfMatch) {
      const r = st.wfDelete.run(wfMatch[1]);
      if (!r.changes) throw new HttpError(404, 'workflow_not_found', 'Không tìm thấy mẫu');
      audit('admin', 'workflow.delete', { id: wfMatch[1] });
      return sendJson(res, 200, { ok: true });
    }

    const jobMatch = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})$/);
    if (method === 'GET' && jobMatch) {
      const row = st.jobGet.get(jobMatch[1]);
      if (!row) throw new HttpError(404, 'job_not_found', 'Không tìm thấy job');
      return sendJson(res, 200, jobView(row));
    }

    const revokeMatch = pathname.match(/^\/api\/agents\/([0-9a-f-]{36})\/revoke$/);
    if (method === 'POST' && revokeMatch) {
      const agent = st.agentGet.get(revokeMatch[1]);
      if (!agent) throw new HttpError(404, 'agent_not_found', 'Không tìm thấy agent');
      st.agentRevoke.run(agent.id);
      conns.get(agent.id)?.ws.close(CLOSE.REVOKED, 'revoked');
      audit('admin', 'agent.revoke', { agentId: agent.id });
      for (const row of st.schByAgent.all(agent.id)) autoPause(row, 'agent_revoked');
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/releases') {
      return sendJson(res, 200, st.relList.all().map(releaseView));
    }
    if (method === 'POST' && pathname === '/api/releases') {
      const { header, zip } = parseUpdateFile(await readRaw(req, MAX_RELEASE));
      const note = cleanNote(url.searchParams.has('note') ? url.searchParams.get('note') : header.note);
      if (st.relGet.get(header.version)) throw new HttpError(409, 'release_exists', `Đã có bản ${header.version}`);
      const newest = st.relList.all().map((r) => r.version).sort(compareVersions).pop();
      if (newest && compareVersions(header.version, newest) <= 0) {
        throw new HttpError(409, 'version_not_newer', `Phiên bản phải lớn hơn bản mới nhất (${newest})`);
      }
      const digest = crypto.createHash('sha256').update(zip).digest('hex');
      const manifest = {
        kind: RELEASE_KIND,
        version: header.version,
        sha256: digest,
        size: zip.length,
        protocol: Number.isInteger(header.protocol) ? header.protocol : PROTOCOL_VERSION,
        createdAt: Number.isFinite(header.createdAt) ? header.createdAt : null,
        publishedAt: Date.now(),
      };
      const sig = signRelease(manifest, keys.privateKey);
      fs.mkdirSync(releasesDir, { recursive: true });
      const tmp = releaseFile(header.version) + '.tmp';
      fs.writeFileSync(tmp, zip);
      fs.renameSync(tmp, releaseFile(header.version));
      st.relInsert.run(header.version, digest, zip.length, JSON.stringify(manifest), sig, Date.now(), note || null);
      audit('admin', 'release.upload', { version: header.version, sha256: digest, size: zip.length, note });
      log(`Đã nhận bản agent ${header.version} (${(zip.length / 1024 / 1024).toFixed(1)} MB)`);
      const pruned = pruneReleases();
      return sendJson(res, 201, { ...releaseView(st.relGet.get(header.version)), pruned });
    }
    const noteMatch = pathname.match(/^\/api\/releases\/([0-9.]{5,20})\/note$/);
    if (method === 'PUT' && noteMatch) {
      const rel = st.relGet.get(noteMatch[1]);
      if (!rel) throw new HttpError(404, 'release_not_found', 'Không có bản phát hành này');
      const body = await readJson(req);
      if (typeof body.note !== 'string') throw new HttpError(400, 'bad_request', 'Thiếu ghi chú');
      const note = cleanNote(body.note);
      st.relSetNote.run(note || null, rel.version);
      audit('admin', 'release.note', { version: rel.version, note });
      return sendJson(res, 200, releaseView(st.relGet.get(rel.version)));
    }
    const relMatch = pathname.match(/^\/api\/releases\/([0-9.]{5,20})(\/rollout)?$/);
    if (relMatch && ((method === 'POST' && relMatch[2]) || (method === 'DELETE' && !relMatch[2]))) {
      const rel = st.relGet.get(relMatch[1]);
      if (!rel) throw new HttpError(404, 'release_not_found', 'Không có bản phát hành này');
      if (method === 'DELETE') {
        if (st.relInUse.get(rel.version).n) throw new HttpError(409, 'release_in_use', 'Đang có agent cập nhật lên bản này');
        st.relDelete.run(rel.version);
        fs.rmSync(releaseFile(rel.version), { force: true });
        audit('admin', 'release.delete', { version: rel.version });
        return sendJson(res, 200, { ok: true });
      }
      const body = await readJson(req);
      const rows = body.all === true
        ? st.agentList.all()
        : (Array.isArray(body.agentIds) ? body.agentIds : []).filter((x) => typeof x === 'string').map((x) => st.agentGet.get(x)).filter(Boolean);
      if (!rows.length) throw new HttpError(400, 'no_agents', 'Chưa chọn agent nào');
      const targeted = [];
      const skipped = [];
      for (const a of rows) {
        if (a.revoked) {
          if (body.all !== true) skipped.push({ id: a.id, name: a.name, reason: 'revoked' });
          continue;
        }
        if (isVersion(a.version) && compareVersions(rel.version, a.version) <= 0) {
          skipped.push({ id: a.id, name: a.name, reason: 'already_newer' });
          continue;
        }
        const c = conns.get(a.id);
        if (c && !c.selfUpdate) {
          skipped.push({ id: a.id, name: a.name, reason: 'not_supported' });
          continue;
        }
        st.agentSetTarget.run(rel.version, Date.now(), a.id);
        maybeSendUpdate(a.id);
        targeted.push(a.id);
      }
      audit('admin', 'release.rollout', { version: rel.version, targeted, skipped: skipped.map((x) => ({ id: x.id, reason: x.reason })) });
      return sendJson(res, 200, { version: rel.version, targeted, skipped });
    }
    const updMatch = pathname.match(/^\/api\/agents\/([0-9a-f-]{36})\/update\/(cancel|retry)$/);
    if (method === 'POST' && updMatch) {
      const agent = st.agentGet.get(updMatch[1]);
      if (!agent) throw new HttpError(404, 'agent_not_found', 'Không tìm thấy agent');
      if (!agent.target_version) throw new HttpError(409, 'no_update', 'Agent không có lệnh cập nhật nào');
      if (updMatch[2] === 'cancel') {
        st.agentClearTarget.run(Date.now(), agent.id);
        conns.get(agent.id)?.ws.send(JSON.stringify({ t: 'update_cancel', version: agent.target_version }));
      } else {
        st.agentSetTarget.run(agent.target_version, Date.now(), agent.id);
        maybeSendUpdate(agent.id);
      }
      audit('admin', `agent.update_${updMatch[2]}`, { agentId: agent.id, version: agent.target_version });
      return sendJson(res, 200, agentView(st.agentGet.get(agent.id)));
    }

    if (method === 'GET' && pathname === '/api/audit') {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') ?? '100', 10) || 100, 1), 500);
      return sendJson(res, 200, st.auditList.all(limit).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })));
    }

    throw new HttpError(404, 'not_found', 'Không có API này');
  }

  function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
    const headers = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' };
    const index = path.join(webDir, 'index.html');
    let rel;
    try {
      rel = decodeURIComponent(url.pathname.slice(1));
    } catch {
      throw new HttpError(400, 'bad_path', 'Đường dẫn không hợp lệ');
    }
    let file = rel ? path.resolve(webDir, rel) : index;
    if (!file.startsWith(webDir + path.sep)) throw new HttpError(404, 'not_found', 'Không tìm thấy trang');
    const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();
    if (!isFile(file)) {
      if (path.extname(rel)) throw new HttpError(404, 'not_found', 'Không tìm thấy trang');
      file = index;
    }
    if (!isFile(file)) {
      res.writeHead(503, { ...headers, 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : NOT_BUILT_HTML);
    }
    const immutable = file.startsWith(path.join(webDir, 'assets') + path.sep);
    res.writeHead(200, {
      ...headers,
      'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(file));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.code, message: e.message });
      log('Lỗi không mong đợi:', e);
      sendJson(res, 500, { error: 'internal', message: 'Lỗi máy chủ' });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== '/agent') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  let sweeper = null;
  let scheduler = null;
  function sweep() {
    const now = Date.now();
    const r = st.jobExpire.run(now, now);
    if (r.changes) log(`${r.changes} job hết hạn`);
    for (const id of jobSecrets.keys()) {
      const row = st.jobGet.get(id);
      if (!row || !['queued', 'sent', 'running'].includes(row.status)) jobSecrets.delete(id);
    }
    for (const [, c] of conns) {
      if (now - c.lastMsg > cfg.heartbeatMs * 3) c.ws.terminate();
    }
    for (const a of st.agentOfflineCandidates.all(now - cfg.offlineAlertMs)) {
      if (conns.has(a.id) || now - Math.max(a.last_seen, startedAt) < cfg.offlineAlertMs) continue;
      st.agentSetOfflineAlert.run(now, a.id);
      audit(`agent:${a.id}`, 'agent.offline_long', { minutes: Math.round((now - a.last_seen) / 60_000) });
      log(`Agent ${a.name} mất kết nối quá ${Math.round(cfg.offlineAlertMs / 60_000)} phút`);
    }
  }

  return {
    get port() {
      return server.address()?.port ?? cfg.port;
    },
    db,
    start() {
      return new Promise((resolve) => {
        server.listen(cfg.port, cfg.host, () => {
          sweeper = setInterval(sweep, cfg.sweepMs);
          sweeper.unref?.();
          realignSchedules();
          scheduler = setInterval(tickSchedules, cfg.scheduleTickMs);
          scheduler.unref?.();
          log(`Master chạy tại http://${cfg.host}:${server.address().port}`);
          resolve();
        });
      });
    },
    async stop() {
      clearInterval(sweeper);
      clearInterval(scheduler);
      for (const [, c] of conns) c.ws.terminate();
      await new Promise((r) => wss.close(r));
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      db.close();
    },
  };
}
