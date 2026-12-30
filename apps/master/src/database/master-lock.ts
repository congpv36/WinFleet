import pg from 'pg';
import type { Log } from '../config/master-config.js';

const LOCK_KEY = 7_305_110_001;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class MasterLock {
  private client: pg.Client | null = null;
  private released = false;

  constructor(
    private readonly url: string,
    private readonly log: Log,
    private readonly onLost: () => void,
  ) {}

  async acquire(waitMs = 5000): Promise<void> {
    const client = new pg.Client({ connectionString: this.url, connectionTimeoutMillis: 10_000, keepAlive: true });
    client.on('error', () => {});
    try {
      await client.connect();
      const end = Date.now() + waitMs;
      for (;;) {
        const r = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY]);
        if (r.rows[0].ok) break;
        if (Date.now() > end) throw new Error('Đã có Master khác đang chạy trên cơ sở dữ liệu này');
        await sleep(250);
      }
    } catch (e) {
      await client.end().catch(() => {});
      throw e;
    }
    this.client = client;
    client.once('end', () => void this.recover());
  }

  private async recover(): Promise<void> {
    if (this.released) return;
    this.client = null;
    this.log('Mất kết nối PostgreSQL, đang nối lại');
    for (let i = 0; i < 30 && !this.released; i++) {
      try {
        await this.acquire(1000);
        this.log('Đã nối lại PostgreSQL');
        return;
      } catch {
        await sleep(1000);
      }
    }
    if (!this.released) this.onLost();
  }

  async release(): Promise<void> {
    this.released = true;
    await this.client?.end().catch(() => {});
    this.client = null;
  }
}
