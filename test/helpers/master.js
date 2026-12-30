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

process.on('beforeExit', async () => {
  const names = [...created];
  created.clear();
  if (!names.length) return;
  await withClient(ADMIN_URL, async (c) => {
    for (const n of names) await c.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
  });
});

export function createMaster(opts) {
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
    },
    async stop() {
      const m = running;
      running = null;
      await m?.stop();
    },
    query: (sql, params) => query(url, sql, params),
  };
}
