import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFakeGoogle } from './helpers/google.js';
import { createMaster } from './helpers/master.js';

const FILE = 'fake_Spreadsheet-Id_0123456789abcdef';
const LINK = `https://docs.google.com/spreadsheets/d/${FILE}/edit?gid=7#gid=7`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opshub-sources-'));
const google = createFakeGoogle();
const logs = [];
let master;

async function api(p, { method = 'GET', body } = {}) {
  const res = await fetch(`http://127.0.0.1:${master.port}/api${p}`, {
    method,
    headers: { cookie: 'winfleet_session=test-admin-token', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const post = (p, body = {}) => api(p, { method: 'POST', body });
const denied = (r, status, error) => assert.deepEqual([r.status, r.body.error], [status, error]);

before(async () => {
  master = createMaster({ port: 0, host: '127.0.0.1', dataDir, adminToken: 'test-admin-token', googleFetch: google.fetch, log: (...a) => logs.push(a.join(' ')) });
  await master.start();
});
after(async () => {
  await master.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(async () => {
  google.fail = null;
  google.calls.length = 0;
  google.writeKey(dataDir);
  google.files.clear();
  google.files.set(FILE, {
    title: 'Settings plan',
    tabs: [
      { id: 0, title: 'Notes', values: [] },
      { id: 7, title: "PlayWin's settings", values: [['software', 'odds'], [], ['PLAYWIN', '-0.03 >> 0.70', '', ' '], ['', '']] },
      { id: 9, title: 'Chart', type: 'OBJECT', values: [] },
    ],
  });
  await master.query('DELETE FROM data_sources');
});

test('key file: missing, malformed, not a service account, then ready; the private key is never returned', async () => {
  const file = path.join(dataDir, 'google-service-account.json');
  fs.rmSync(file);
  let r = await api('/sources');
  assert.deepEqual(r.body.account, { email: null, error: 'google_key_missing' });
  denied(await post('/sources/inspect', { url: LINK }), 409, 'google_key_missing');
  fs.writeFileSync(file, 'not json');
  denied(await post('/sources/inspect', { url: LINK }), 409, 'google_key_invalid');
  for (const change of [{ type: 'authorized_user' }, { private_key: 'broken' }, { client_email: undefined }]) {
    google.writeKey(dataDir, change);
    assert.equal((await api('/sources')).body.account.error, 'google_key_invalid');
  }
  google.writeKey(dataDir);
  r = await api('/sources');
  assert.equal(r.body.account.email, google.email);
  assert.doesNotMatch(JSON.stringify(r.body), /PRIVATE KEY/);
  assert.equal(google.calls.length, 0);
});

test('key upload: checked with Google first, saved without extra fields, a bad key never replaces a working one', async () => {
  const file = path.join(dataDir, 'google-service-account.json');
  const put = (key) => api('/sources/account', { method: 'PUT', body: { key } });
  const good = { type: 'service_account', project_id: 'x', client_email: google.email, private_key: google.privateKey, token_uri: 'https://evil.example/token' };
  fs.rmSync(file);
  for (const key of [undefined, null, 'text', [], {}, { ...good, type: 'authorized_user' }, { ...good, private_key: 'broken' }]) denied(await put(key), 400, 'google_key_invalid');
  assert.equal(google.calls.length, 0);
  assert.equal(fs.existsSync(file), false);

  const saved = await put(good);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.email, google.email);
  assert.doesNotMatch(JSON.stringify(saved.body), /PRIVATE KEY/);
  assert.deepEqual(google.calls.map((c) => c.url.href), ['https://oauth2.googleapis.com/token']);
  const before = fs.readFileSync(file, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(before)), ['type', 'client_email', 'private_key']);
  assert.equal((await post('/sources/inspect', { url: LINK })).status, 200);

  google.fail = 'key';
  denied(await put({ ...good, client_email: 'other@example.iam.gserviceaccount.com' }), 409, 'google_key_rejected');
  google.fail = 'network';
  denied(await put(good), 502, 'google_unreachable');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(dataDir).filter((f) => f.endsWith('.tmp')), []);
  const audit = JSON.stringify((await api('/audit')).body);
  assert.match(audit, /source\.key_update/);
  assert.doesNotMatch(audit, /PRIVATE KEY/);
});

test('links: only Google Sheets links are accepted and nothing is requested for others', async () => {
  const bad = [undefined, 5, '', 'abc', `http://docs.google.com/spreadsheets/d/${FILE}/edit`, `https://evil.example/spreadsheets/d/${FILE}/edit`, `https://docs.google.com.evil.example/spreadsheets/d/${FILE}`,
    `https://docs.google.com/document/d/${FILE}/edit`, 'https://docs.google.com/spreadsheets/d/e/2PACX-abc/pubhtml', 'https://docs.google.com/spreadsheets/d/../../x'];
  for (const url of bad) denied(await post('/sources/inspect', { url }), 400, 'invalid_sheet_link');
  assert.equal(google.calls.length, 0);
  for (const url of [LINK, `  https://docs.google.com/spreadsheets/u/1/d/${FILE}/edit#gid=7 `]) {
    const r = await post('/sources/inspect', { url });
    assert.deepEqual(r.body, { title: 'Settings plan', tabs: [{ id: 0, title: 'Notes' }, { id: 7, title: "PlayWin's settings" }], selected: 7 });
  }
  assert.equal((await post('/sources/inspect', { url: `https://docs.google.com/spreadsheets/d/${FILE}` })).body.selected, 0);
});

test('add a tab: rows are stored, access is read-only, the same tab cannot be added twice', async () => {
  denied(await post('/sources', { url: LINK }), 400, 'invalid_sheet_tab');
  denied(await post('/sources', { url: LINK, sheetId: 12345 }), 404, 'sheet_tab_not_found');
  const r = await post('/sources', { url: LINK, sheetId: 7 });
  assert.equal(r.status, 201);
  assert.equal(r.body.sheetTitle, "PlayWin's settings");
  assert.deepEqual(r.body.rows, [['software', 'odds'], [], ['PLAYWIN', '-0.03 >> 0.70']]);
  assert.equal(r.body.rowCount, 3);
  assert.equal(google.scope, 'https://www.googleapis.com/auth/spreadsheets.readonly');
  assert.ok(google.calls.every((c) => c.method === 'GET' || c.url.pathname === '/token'));
  denied(await post('/sources', { url: LINK, sheetId: 7 }), 409, 'source_exists');
  const list = (await api('/sources')).body.sources;
  assert.equal(list.length, 1);
  assert.equal(list[0].rows, undefined);
});

test('sync: reports changes, follows a renamed tab, keeps the old data when Google fails', async () => {
  const { id } = (await post('/sources', { url: LINK, sheetId: 7 })).body;
  assert.equal((await post(`/sources/${id}/sync`)).body.changed, false);
  const tab = google.files.get(FILE).tabs[1];
  tab.title = 'Renamed';
  tab.values = [['software'], ['CHANGED']];
  const r = await post(`/sources/${id}/sync`);
  assert.equal(r.body.changed, true);
  assert.equal(r.body.source.sheetTitle, 'Renamed');

  google.files.get(FILE).private = true;
  denied(await post(`/sources/${id}/sync`), 409, 'sheet_not_shared');
  let s = (await api(`/sources/${id}`)).body;
  assert.deepEqual(s.rows, [['software'], ['CHANGED']]);
  assert.equal(s.lastError, 'sheet_not_shared');
  google.files.get(FILE).private = false;
  await post(`/sources/${id}/sync`);
  s = (await api(`/sources/${id}`)).body;
  assert.equal(s.lastError, null);

  assert.equal((await api(`/sources/${id}`, { method: 'DELETE' })).status, 200);
  denied(await api(`/sources/${id}`), 404, 'source_not_found');
  denied(await post(`/sources/${id}/sync`), 404, 'source_not_found');
  const actions = (await api('/audit')).body.map((x) => x.action);
  for (const a of ['source.create', 'source.sync', 'source.delete']) assert.ok(actions.includes(a), a);
});

test('Google errors are explained and secrets stay out of the log', async () => {
  const cases = { key: [409, 'google_key_rejected'], disabled: [409, 'google_api_disabled'], native: [409, 'sheet_not_native'], busy: [429, 'google_busy'], network: [502, 'google_unreachable'] };
  for (const [fail, [status, code]] of Object.entries(cases)) {
    google.fail = fail;
    denied(await post('/sources/inspect', { url: LINK }), status, code);
  }
  google.fail = null;
  denied(await post('/sources/inspect', { url: LINK.replace(FILE, 'another_file_0123456789abcdef') }), 404, 'sheet_not_found');
  assert.doesNotMatch(logs.join('\n'), /PRIVATE KEY|fake-access-token/);
});

test('size limits: 500 rows and 100 columns with data; empty grid space does not count', async () => {
  const tab = google.files.get(FILE).tabs[1];
  tab.grid = [5000, 200];
  tab.values = Array.from({ length: 500 }, (_, i) => [String(i)]);
  const ok = await post('/sources', { url: LINK, sheetId: 7 });
  assert.equal(ok.body.rowCount, 500);
  tab.values.push(['one too many']);
  denied(await post(`/sources/${ok.body.id}/sync`), 409, 'sheet_too_large');
  tab.values = [Array.from({ length: 101 }, () => 'x')];
  denied(await post(`/sources/${ok.body.id}/sync`), 409, 'sheet_too_large');
});
