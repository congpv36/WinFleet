export type Params = Record<string, unknown>;
export interface TaskDef {
  title: string;
  readOnly: boolean;
  secretParams?: string[];
}
export interface KeyPair {
  publicKey: string;
  privateKey: string;
}
export interface ReleaseManifest {
  kind: string;
  version: string;
  sha256: string;
  size: number;
  protocol: number;
  createdAt: number | null;
  publishedAt: number;
}
export type ParamsResult = { ok: true; params: Params } | { ok: false; error: string };

export const PROTOCOL_VERSION: number;
export const FINAL_STATUSES: string[];
export const CLOSE: Record<'HELLO_TIMEOUT' | 'BAD_JSON' | 'HELLO_REQUIRED' | 'AUTH_FAILED' | 'REPLACED' | 'STALE' | 'REVOKED', number>;
export const UPDATE_STATES: string[];
export const UPDATE_BUSY_STATES: string[];
export const EXIT_UPDATE: number;
export const RELEASE_KIND: string;
export const TASK_CATALOG: Record<string, TaskDef>;

export function normalizeMac(input: unknown): string | null;
export function validateParams(type: unknown, params: unknown): ParamsResult;
export function splitSecretParams(type: string, params: Params): { publicParams: Params; secrets: Record<string, string> };
export function stableStringify(value: unknown): string;
export function generateKeyPair(): KeyPair;
export function signJob(job: object, privateKeyPem: string): string;
export function verifyJob(job: object, signature: string, publicKeyPem: string): boolean;
export function signRelease(manifest: ReleaseManifest, privateKeyPem: string): string;
export function verifyRelease(manifest: ReleaseManifest, signature: string, publicKeyPem: string): boolean;
export function sha256(s: unknown): string;
export function randomToken(bytes?: number): string;
export function safeEqualHex(a: unknown, b: unknown): boolean;
export function isVersion(v: unknown): v is string;
export function compareVersions(a: string, b: string): number;
