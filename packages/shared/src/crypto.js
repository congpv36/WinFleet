import crypto from 'node:crypto';

/** JSON ổn định (khóa sắp xếp) để cùng một job luôn ra cùng một chuỗi byte khi ký/kiểm. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

/** Cặp khóa Ed25519 của Master. Khóa riêng ký job, khóa công khai phát cho agent lúc enroll. */
export function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

export function signJob(job, privateKeyPem) {
  const data = Buffer.from(stableStringify(job));
  return crypto.sign(null, data, crypto.createPrivateKey(privateKeyPem)).toString('base64');
}

export function verifyJob(job, signatureB64, publicKeyPem) {
  try {
    const data = Buffer.from(stableStringify(job));
    return crypto.verify(
      null,
      data,
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(String(signatureB64), 'base64'),
    );
  } catch {
    return false;
  }
}

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function safeEqualHex(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

// ---------- Bản phát hành agent (tự cập nhật) ----------
/**
 * Chữ ký bản phát hành dùng tiền tố riêng (tách miền), nên chữ ký job không bao giờ dùng được làm chữ ký
 * bản cập nhật và ngược lại, kể cả khi cùng một khóa Master ký cả hai.
 */
export const RELEASE_KIND = 'agent-release';
const RELEASE_DOMAIN = 'opshub:agent-release:v1\n';

export function signRelease(manifest, privateKeyPem) {
  if (manifest?.kind !== RELEASE_KIND) throw new Error('manifest.kind phải là agent-release');
  const data = Buffer.from(RELEASE_DOMAIN + stableStringify(manifest));
  return crypto.sign(null, data, crypto.createPrivateKey(privateKeyPem)).toString('base64');
}

export function verifyRelease(manifest, signatureB64, publicKeyPem) {
  if (manifest?.kind !== RELEASE_KIND) return false;
  try {
    const data = Buffer.from(RELEASE_DOMAIN + stableStringify(manifest));
    return crypto.verify(null, data, crypto.createPublicKey(publicKeyPem), Buffer.from(String(signatureB64), 'base64'));
  } catch {
    return false;
  }
}

const VERSION_RE = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
export const isVersion = (v) => typeof v === 'string' && VERSION_RE.test(v);

/** So sánh phiên bản x.y.z: âm nếu a < b, 0 nếu bằng, dương nếu a > b. Sai định dạng thì ném lỗi. */
export function compareVersions(a, b) {
  if (!isVersion(a) || !isVersion(b)) throw new Error(`Phiên bản không hợp lệ: ${a} / ${b}`);
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
