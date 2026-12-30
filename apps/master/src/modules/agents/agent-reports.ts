import { cleanText } from '../../common/text.js';

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const pick = <T extends string>(list: readonly T[], v: unknown): T | null => (list.includes(v as T) ? (v as T) : null);

const APP_SOURCES = ['config', 'registry', 'shortcut', 'running', 'folder'] as const;
const BROWSER_CHANNELS = ['msedge', 'chrome'] as const;
const HEALTH_IDS = ['clock', 'disk', 'write', 'state', 'session', 'memory', 'os', 'playwin', 'browser', 'crash'] as const;
const HEALTH_LEVELS = ['ok', 'warn', 'error'] as const;
const CRASH_KINDS = ['uncaughtException', 'unhandledRejection', 'launcher'] as const;

export interface AppInfo {
  path: string | null;
  source: string | null;
  version: string | null;
}
export interface BrowserInfo {
  channel: string | null;
  path: string | null;
  version: string | null;
}
export interface AgentApps {
  playwin?: AppInfo & { others: AppInfo[]; error: string | null };
  browser?: BrowserInfo & { source: string | null; others: BrowserInfo[]; error: string | null };
}
export interface HealthCheck {
  id: string;
  level: string;
  value: string | null;
  msg: string | null;
}
export interface AgentHealth {
  at: number | null;
  checks: HealthCheck[];
}
export interface AgentCrash {
  at: number;
  version: string | null;
  kind: string | null;
  message: string | null;
  where: string | null;
}

function cleanAppInfo(a: unknown): AgentApps['playwin'] | null {
  if (!isObject(a)) return null;
  const one = (x: Raw | null | undefined): AppInfo => ({
    path: cleanText(x?.path, 260) || null,
    source: pick(APP_SOURCES, x?.source),
    version: cleanText(x?.version, 32) || null,
  });
  return {
    ...one(a),
    others: (Array.isArray(a.others) ? a.others : []).slice(0, 5).map(one).filter((o) => o.path),
    error: a.path ? null : cleanText(a.error, 300) || null,
  };
}

function cleanBrowserInfo(b: unknown): AgentApps['browser'] | null {
  if (!isObject(b)) return null;
  const one = (x: Raw | null | undefined): BrowserInfo => ({
    channel: pick(BROWSER_CHANNELS, x?.channel),
    path: cleanText(x?.path, 260) || null,
    version: cleanText(x?.version, 32) || null,
  });
  const main = one(b);
  return {
    ...main,
    source: pick(['config', 'auto'] as const, b.source),
    others: (Array.isArray(b.others) ? b.others : []).slice(0, 3).map(one).filter((o) => o.channel),
    error: main.channel ? null : cleanText(b.error, 300) || null,
  };
}

export function cleanApps(apps: unknown): AgentApps | null {
  if (!isObject(apps)) return null;
  const out: AgentApps = {};
  const playwin = cleanAppInfo(apps.playwin);
  if (playwin) out.playwin = playwin;
  const browser = cleanBrowserInfo(apps.browser);
  if (browser) out.browser = browser;
  return Object.keys(out).length ? out : null;
}

export function cleanHealth(h: unknown): AgentHealth | null {
  if (!isObject(h) || !Array.isArray(h.checks)) return null;
  const seen = new Set<string>();
  const checks: HealthCheck[] = [];
  for (const c of h.checks.slice(0, 20)) {
    const id = pick(HEALTH_IDS, c?.id);
    const level = pick(HEALTH_LEVELS, c?.level);
    if (!id || !level || seen.has(id)) continue;
    seen.add(id);
    checks.push({ id, level, value: cleanText(c.value, 64) || null, msg: cleanText(c.msg, 300) || null });
  }
  return { at: Number.isFinite(h.at) ? (h.at as number) : null, checks };
}

export function cleanCrash(c: unknown): AgentCrash | null {
  if (!isObject(c) || !Number.isFinite(c.at)) return null;
  return {
    at: c.at as number,
    version: cleanText(c.version, 32) || null,
    kind: pick(CRASH_KINDS, c.kind),
    message: cleanText(c.message, 300) || null,
    where: cleanText(c.where, 200) || null,
  };
}

export const healthErrors = (h: AgentHealth | null | undefined): string[] =>
  (h?.checks ?? []).filter((c) => c.level === 'error').map((c) => c.id);
