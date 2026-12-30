import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const failure = (code, status, extra) => json(code, { error: { code, status, message: status, ...extra } });

export function createFakeGoogle() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const email = 'winfleet-test@example-project.iam.gserviceaccount.com';
  const google = {
    email,
    privateKey,
    files: new Map(),
    calls: [],
    fail: null,
    writeKey: (dataDir, change = {}) => {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'google-service-account.json'), JSON.stringify({ type: 'service_account', client_email: email, private_key: privateKey, ...change }));
    },
    async fetch(input, init) {
      const url = new URL(String(input?.url ?? input));
      google.calls.push({ method: init.method, url });
      if (google.fail === 'network') throw new TypeError('fetch failed');
      if (url.href === 'https://oauth2.googleapis.com/token') {
        const assertion = new URLSearchParams(String(init.body)).get('assertion') ?? '';
        const [head, body, signature] = assertion.split('.');
        const valid = signature && crypto.verify('sha256', Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url'));
        const claims = valid ? JSON.parse(Buffer.from(body, 'base64url').toString()) : {};
        if (google.fail === 'key' || claims.iss !== email) return json(400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
        google.scope = claims.scope;
        return json(200, { access_token: 'fake-access-token', expires_in: 3600, token_type: 'Bearer' });
      }
      if (new Headers(init.headers).get('authorization') !== 'Bearer fake-access-token') return failure(401, 'UNAUTHENTICATED');
      if (google.fail === 'disabled') return failure(403, 'PERMISSION_DENIED', { details: [{ reason: 'SERVICE_DISABLED' }] });
      if (google.fail === 'native') return failure(400, 'FAILED_PRECONDITION');
      if (google.fail === 'busy') return failure(429, 'RESOURCE_EXHAUSTED');
      const [, id, range] = /^\/v4\/spreadsheets\/([^/]+)(?:\/values\/(.+))?$/.exec(url.pathname) ?? [];
      const file = google.files.get(id);
      if (url.hostname !== 'sheets.googleapis.com' || !file) return failure(404, 'NOT_FOUND');
      if (file.private) return failure(403, 'PERMISSION_DENIED');
      if (!range) {
        return json(200, {
          properties: { title: file.title },
          sheets: file.tabs.map((t) => ({
            properties: { sheetId: t.id, title: t.title, sheetType: t.type ?? 'GRID', ...(t.type ? {} : { gridProperties: { rowCount: t.grid?.[0] ?? 1000, columnCount: t.grid?.[1] ?? 26 } }) },
          })),
        });
      }
      const [, name, rows, columns] = /^'(.*)'!R1C1:R(\d+)C(\d+)$/.exec(decodeURIComponent(range)) ?? [];
      const tab = file.tabs.find((t) => t.title === name?.replaceAll("''", "'"));
      if (!tab || Number(rows) > (tab.grid?.[0] ?? 1000) || Number(columns) > (tab.grid?.[1] ?? 26)) return failure(400, 'INVALID_ARGUMENT');
      return json(200, { range, majorDimension: 'ROWS', values: tab.values.slice(0, Number(rows)).map((r) => r.slice(0, Number(columns))) });
    },
  };
  return google;
}
