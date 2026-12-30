import pg from 'pg';

try {
  process.loadEnvFile('.env');
} catch {}
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  console.error('Thiếu TEST_DATABASE_URL (xem .env.example)');
  process.exit(1);
}
const c = new pg.Client({ connectionString: url });
await c.connect();
const { rows } = await c.query("SELECT datname FROM pg_database WHERE datname LIKE 'wf\\_test\\_%'");
for (const { datname } of rows) await c.query(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`);
await c.end();
