import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'opshub.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      secret_hash TEXT NOT NULL,
      hostname TEXT,
      platform TEXT,
      version TEXT,
      capabilities TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      last_seen INTEGER,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS enroll_tokens (
      token_hash TEXT PRIMARY KEY,
      label TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agents(id),
      type TEXT NOT NULL,
      params TEXT NOT NULL,
      status TEXT NOT NULL,
      result TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      created_by TEXT,
      expires_at INTEGER NOT NULL,
      sent_at INTEGER,
      started_at INTEGER,
      finished_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS jobs_agent_status ON jobs(agent_id, status);
    CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created_at);

    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      actor TEXT,
      action TEXT NOT NULL,
      detail TEXT
    );

    -- Mẫu công việc: danh sách bước [{type, params}], KHÔNG chứa tham số bí mật (mật khẩu).
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      steps TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    -- Đợt việc: nhiều job giao cùng lúc cho một agent.
    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      name TEXT,
      workflow_id TEXT,
      agent_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    -- Bản phát hành agent (tự cập nhật): file nằm ở <dataDir>/releases/<version>.zip, manifest do Master ký.
    CREATE TABLE IF NOT EXISTS releases (
      version TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      size INTEGER NOT NULL,
      manifest TEXT NOT NULL,
      sig TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      agent_id TEXT NOT NULL REFERENCES agents(id),
      steps TEXT NOT NULL,
      secrets TEXT,
      rule TEXT NOT NULL,
      grace_min INTEGER NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      pause_reason TEXT,
      next_run_at INTEGER,
      last_due_at INTEGER,
      last_state TEXT,
      last_reason TEXT,
      last_batch_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS schedules_due ON schedules(enabled, next_run_at);
  `);

  const jobCols = db.prepare('PRAGMA table_info(jobs)').all().map((c) => c.name);
  if (!jobCols.includes('batch_id')) db.exec('ALTER TABLE jobs ADD COLUMN batch_id TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS jobs_batch ON jobs(batch_id)');
  const batchCols = db.prepare('PRAGMA table_info(batches)').all().map((c) => c.name);
  if (!batchCols.includes('schedule_id')) db.exec('ALTER TABLE batches ADD COLUMN schedule_id TEXT');
  const agentCols = db.prepare('PRAGMA table_info(agents)').all().map((c) => c.name);
  for (const [col, type] of [['target_version', 'TEXT'], ['update_state', 'TEXT'], ['update_error', 'TEXT'], ['update_at', 'INTEGER'], ['apps', 'TEXT'], ['health', 'TEXT'], ['last_crash', 'TEXT'], ['offline_alert', 'INTEGER']]) {
    if (!agentCols.includes(col)) db.exec(`ALTER TABLE agents ADD COLUMN ${col} ${type}`);
  }
  const relCols = db.prepare('PRAGMA table_info(releases)').all().map((c) => c.name);
  if (!relCols.includes('note')) db.exec('ALTER TABLE releases ADD COLUMN note TEXT');
  return db;
}
