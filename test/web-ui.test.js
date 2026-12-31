import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMaster } from './helpers/master.js';
import { TASK_CATALOG } from '@opshub/shared';
import { DISPATCH_TASKS, selectableTasks } from '../apps/master/web/src/lib/tasks.js';
import { PERMISSIONS } from '../apps/master/dist/common/permissions.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = [];
const mkdtemp = (p) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `opshub-${p}-`));
  tmp.push(d);
  return d;
};
const INDEX = '<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/app-abc123.js"></script></body></html>';

let master;
let base;
let emptyMaster;
let emptyBase;
before(async () => {
  const web = mkdtemp('web');
  fs.mkdirSync(path.join(web, 'assets'));
  fs.writeFileSync(path.join(web, 'index.html'), INDEX);
  fs.writeFileSync(path.join(web, 'assets', 'app-abc123.js'), 'console.log(1)');
  fs.writeFileSync(path.join(web, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const common = { port: 0, host: '127.0.0.1', adminToken: 'test-admin-token', log: () => {} };
  master = createMaster({ ...common, dataDir: mkdtemp('master'), webDir: web });
  await master.start();
  base = `http://127.0.0.1:${master.port}`;
  emptyMaster = createMaster({ ...common, dataDir: mkdtemp('master'), webDir: mkdtemp('web-empty') });
  await emptyMaster.start();
  emptyBase = `http://127.0.0.1:${emptyMaster.port}`;
});
after(async () => {
  await master.stop();
  await emptyMaster.stop();
  for (const d of tmp) fs.rmSync(d, { recursive: true, force: true });
});

test('phục vụ index.html kèm CSP chặt và nosniff', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(await res.text(), INDEX);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-cache');
});

test('file trong assets/ được cache lâu dài, file khác thì không', async () => {
  const js = await fetch(base + '/assets/app-abc123.js');
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(js.headers.get('cache-control'), /immutable/);
  const svg = await fetch(base + '/favicon.svg');
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
});

test('đường dẫn trang lạ trả index.html; file thiếu và API lạ trả 404', async () => {
  const page = await fetch(base + '/agents');
  assert.equal(page.status, 200);
  assert.equal(await page.text(), INDEX);
  assert.equal((await fetch(base + '/assets/khong-co.js')).status, 404);
  const apiRes = await fetch(base + '/api/khong-co', { headers: { cookie: 'winfleet_session=test-admin-token' } });
  assert.equal(apiRes.status, 404);
  assert.equal((await apiRes.json()).error, 'not_found');
});

test('không đọc được file ngoài thư mục giao diện', async () => {
  for (const p of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/assets/..%2f..%2f..%2fpackage.json']) {
    const res = await fetch(base + p);
    assert.notEqual(res.status, 200, p);
  }
});

test('chưa build giao diện: trả trang hướng dẫn 503', async () => {
  const res = await fetch(emptyBase + '/');
  assert.equal(res.status, 503);
  assert.match(await res.text(), /npm run build:web/);
});

test('nguồn giao diện không dùng innerHTML / dangerouslySetInnerHTML (nguyên tắc 9)', () => {
  const dir = path.join(ROOT, 'apps', 'master', 'web', 'src');
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(jsx?|tsx?)$/.test(e.name)) files.push(p);
    }
  };
  walk(dir);
  assert.ok(files.length > 10, 'không tìm thấy nguồn giao diện');
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(src, /dangerouslySetInnerHTML|\.innerHTML|outerHTML\s*=|insertAdjacentHTML|document\.write/, path.relative(ROOT, f));
  }
});

const { vi } = await import('../apps/master/web/src/i18n/vi.js');
const { en } = await import('../apps/master/web/src/i18n/en.js');

function leaves(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') Object.assign(out, leaves(v, key));
    else out[key] = v;
  }
  return out;
}
const vars = (v) => (typeof v === 'string' ? [...v.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : null);

test('từ điển tiếng Việt và tiếng Anh có đủ khóa như nhau, cùng biến chèn', () => {
  const a = leaves(vi);
  const b = leaves(en);
  assert.deepEqual(Object.keys(b).sort(), Object.keys(a).sort());
  for (const k of Object.keys(a)) {
    assert.ok(['string', 'function'].includes(typeof a[k]) && ['string', 'function'].includes(typeof b[k]), k);
    if (typeof a[k] === 'string' && typeof b[k] === 'string') assert.deepEqual(vars(b[k]), vars(a[k]), `biến chèn khác nhau ở ${k}`);
    if (typeof b[k] === 'function') assert.equal(typeof b[k]({ n: 2, agent: 'X' }), 'string', k);
  }
});

test("mọi khóa t('...') trong nguồn giao diện đều có trong từ điển", () => {
  const dir = path.join(ROOT, 'apps', 'master', 'web', 'src');
  const known = new Set(Object.keys(leaves(vi)));
  const used = new Set();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.jsx?$/.test(e.name) && !p.includes(`${path.sep}i18n${path.sep}`)) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z]+\.[a-zA-Z_]+)['"]/g)) used.add(m[1]);
        for (const m of src.matchAll(/['"]((?:common|nav|sidebar|banner|login|jobStatus|agentStatus|time|result|overview|agents|enroll|dispatch|schedule|jobs|detail|audit|settings|updates|account|users|sources)\.[a-zA-Z_]+)['"]/g)) used.add(m[1]);
      }
    }
  };
  walk(dir);
  assert.ok(used.size > 100, `chỉ thấy ${used.size} khóa`);
  const missing = [...used].filter((k) => !known.has(k) && !PERMISSIONS.includes(k));
  assert.deepEqual(missing, [], 'khóa thiếu trong từ điển');
});

test('the dispatch page offers only the chosen tasks; an old step keeps its own type visible', () => {
  assert.deepEqual(DISPATCH_TASKS, ['app.playwin_public.login_quit']);
  assert.ok(DISPATCH_TASKS.every((type) => TASK_CATALOG[type]));
  assert.deepEqual(selectableTasks(TASK_CATALOG).map(([type]) => type), DISPATCH_TASKS);
  assert.deepEqual(
    selectableTasks(TASK_CATALOG, 'net.mac.read').map(([type]) => type).sort(),
    ['app.playwin_public.login_quit', 'net.mac.read'],
  );
});
