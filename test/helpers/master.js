import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startMaster } from '../../apps/master/dist/master.js';

const ENV_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');
if (!process.env.TEST_DATABASE_URL) {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {}
}
const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL) throw new Error('Thiếu TEST_DATABASE_URL (xem .env.example)');

const created = new Set();

async function withClient(url, fn) {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}
const urlOf = (name) => {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${name}`;
  return u.toString();
};

export async function testDatabase(key) {
  const name = `wf_test_${process.pid}_${crypto.createHash('sha256').update(key).digest('hex').slice(0, 12)}`;
  if (!created.has(name)) {
    created.add(name);
    await withClient(ADMIN_URL, (c) =>
      c.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LOCALE 'C'`),
    );
  }
  return urlOf(name);
}

export const query = (url, sql, params) => withClient(url, async (c) => (await c.query(sql, params)).rows);

const SYSTEM_PROCESS_CONNECTED = '42501';

async function dropDatabase(c, name, attempts = 10) {
  try {
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  } catch (e) {
    if (e.code !== SYSTEM_PROCESS_CONNECTED || attempts <= 1) throw e;
    await new Promise((r) => setTimeout(r, 500));
    await dropDatabase(c, name, attempts - 1);
  }
}

process.on('beforeExit', async () => {
  const names = [...created];
  created.clear();
  if (!names.length) return;
  await withClient(ADMIN_URL, async (c) => {
    for (const n of names) await dropDatabase(c, n);
  });
});

export const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

export async function seedSession(url, { username, token, role = 'admin', mustChange = false }) {
  const id = crypto.randomUUID();
  await withClient(url, async (c) => {
    await c.query("INSERT INTO users (id, username, role, password_hash, must_change_password, created_at) VALUES ($1, $2, $3, 'x', $4, now()) ON CONFLICT (username) DO NOTHING", [id, username, role, mustChange]);
    await c.query(
      "INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) SELECT $1, id, now(), now(), now() + interval '1 day' FROM users WHERE username = $2 ON CONFLICT DO NOTHING",
      [sha256(token), username],
    );
  });
  return id;
}

export function createMaster({ adminToken, ...opts }) {
  let running = null;
  let port = opts.port;
  let url;
  return {
    get port() {
      return port;
    },
    async start() {
      url = opts.databaseUrl ?? (await testDatabase(path.resolve(opts.dataDir)));
      running = await startMaster({ ...opts, databaseUrl: url });
      port = running.port;
      if (adminToken) await seedSession(url, { username: 'admin', token: adminToken });
    },
    async stop() {
      const m = running;
      running = null;
      await m?.stop();
    },
    query: (sql, params) => query(url, sql, params),
  };
}
