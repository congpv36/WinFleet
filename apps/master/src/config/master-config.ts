import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Log = (...args: unknown[]) => void;

export interface MasterOptions {
  databaseUrl: string;
  port?: number;
  host?: string;
  dataDir?: string;
  heartbeatMs?: number;
  sweepMs?: number;
  scheduleTickMs?: number;
  offlineAlertMs?: number;
  defaultJobTtlSec?: number;
  webDir?: string;
  releaseKeep?: number;
  devAutoLogin?: boolean;
  cookieSecure?: boolean;
  trustProxy?: boolean;
  googleFetch?: typeof fetch;
  log?: Log;
}

export class MasterConfig {
  readonly databaseUrl: string;
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  readonly heartbeatMs: number;
  readonly sweepMs: number;
  readonly scheduleTickMs: number;
  readonly offlineAlertMs: number;
  readonly defaultJobTtlSec: number;
  readonly webDir: string;
  readonly releaseKeep: number;
  readonly devAutoLogin: boolean;
  readonly cookieSecure: boolean;
  readonly trustProxy: boolean;
  readonly googleFetch: typeof fetch | undefined;
  readonly log: Log;
  readonly startedAt = Date.now();

  constructor(o: MasterOptions) {
    if (!o.databaseUrl) throw new Error('Thiếu DATABASE_URL (xem .env.example)');
    this.databaseUrl = o.databaseUrl;
    this.port = o.port ?? 8080;
    this.host = o.host ?? '0.0.0.0';
    this.dataDir = path.resolve(o.dataDir ?? './data');
    this.heartbeatMs = o.heartbeatMs ?? 30_000;
    this.sweepMs = o.sweepMs ?? 10_000;
    this.scheduleTickMs = o.scheduleTickMs ?? 1000;
    this.offlineAlertMs = o.offlineAlertMs ?? 30 * 60_000;
    this.defaultJobTtlSec = o.defaultJobTtlSec ?? 300;
    this.webDir = path.resolve(o.webDir ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist'));
    this.releaseKeep = Number.isInteger(o.releaseKeep) && o.releaseKeep! >= 1 ? o.releaseKeep! : 5;
    this.devAutoLogin = o.devAutoLogin === true;
    this.cookieSecure = o.cookieSecure === true;
    this.trustProxy = o.trustProxy === true;
    this.googleFetch = o.googleFetch;
    this.log = o.log ?? ((...a) => console.log(new Date().toISOString(), ...a));
  }
}
