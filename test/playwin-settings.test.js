import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { TASK_CATALOG, splitSecretParams, validateParams } from '@opshub/shared';
import { findRunningApp } from '../apps/agent/src/tasks/electron-attach.js';
import { cleanSettings, playwinSettingsRead } from '../apps/agent/src/tasks/playwin-settings-read.js';
import { builtinTasks } from '../apps/agent/src/tasks/index.js';

const TYPE = 'app.playwin.settings.read';
const USER = 'nguoi-dung-gia';
const PASS = 'MatKhauGia!@#9';
const PROXY_SECRET = 'proxy-bi-mat-gia';

const side = (name, extra = {}) => ({
  id: 1, name, generalSetting: 'BetAll', betOpposite: 0, checkOdd: 0, oddFrom: '0.01', oddTo: '-0.01',
  amountRounderSetting: { rounder: 1, roundType: 'auto', roundValue: '1' }, ...extra,
});
const RAW = {
  setting: {
    id: 'x', profitMin: '-0.03', profitMax: '0.70', gameType: 'Running', oddsLessThan: 1, oddsLessThanValue: '0.50',
    ipAddress: '10.9.8.7', port: '8000', username: 'proxy-user-gia', password: PROXY_SECRET, unknownField: PROXY_SECRET,
    settingTotalGoal: { enable: 0, from: 0, to: 0 },
    settingScoreList: { enable: 1, list: [{ home: '1', away: '0' }, { home: '', away: '' }] },
  },
  platforms: [{ id: 'p', name: 'sports-book1', platform: 'Viva88Bet', url: 'https://example.invalid', betFixedAmountValue: '600', delayNormal: '6', delaySameGame: '9', minSuccessCount: '7', maxSuccessCount: '9' }],
  pairs: [{
    id: 1, key: 'Viva88Bet_Ps3838', isValid: 1, sportBook1: side('Viva88Bet'),
    sportBook2: side('Ps3838', { generalSetting: 'BetSelected', FT_Over: 1, FT_Under: 0, FT_Over_Detail: { betTo: { betAll: 0, hdp_0_25: 1, hdp_1: 0, hdp_2: 1 }, range: { running: 1, today: 0, early: 0, allMinutes: 1, arrayMinutes: [], checkOdd: 0 } } }),
  }],
  leagueFilter: { id: 'f', filterType: 'Block', blockMajorLeague: 1, allowMajorLeague: 0 },
  blockLeagues: [{ id: 1, league: 'Vietnam' }],
  allowLeagues: [],
  leagueRandomizers: [],
};

function driver({ running = true, endpoint = 'http://127.0.0.1:1', ready = 'signed_in', mainScreen = true, readError } = {}) {
  const calls = [];
  const app = {
    waitForReady: async () => ready,
    submitLogin: async () => calls.push('submit'),
    waitForOutcome: async () => ({ kind: 'success' }),
    waitForMainScreen: async () => mainScreen,
    evaluateMain: async () => {
      calls.push('read');
      if (readError) throw readError;
      return structuredClone(RAW);
    },
    close: async () => calls.push('close'),
    detach: async () => calls.push('detach'),
  };
  return {
    calls,
    find: async () => ({ running, endpoint: running ? endpoint : null }),
    launch: async () => (calls.push('launch'), app),
    attach: async () => (calls.push('attach'), app),
  };
}
const run = (d) => playwinSettingsRead.run({ username: USER, password: PASS }, { playwinDriver: d, playwinExe: 'C:\\gia\\PlayWin-Internal.exe' });

test('task is registered on both sides and hides the password', () => {
  assert.ok(TASK_CATALOG[TYPE]);
  assert.equal(builtinTasks[TYPE], playwinSettingsRead);
  assert.equal(validateParams(TYPE, { username: USER }).ok, false);
  assert.equal(splitSecretParams(TYPE, { username: USER, password: PASS }).publicParams.password, '***');
  assert.equal(builtinTasks['app.playwin.login'].app, playwinSettingsRead.app, 'both PlayWin tasks share one lock');
});

test('cleanSettings keeps known settings only, no proxy account or password', () => {
  const s = cleanSettings(structuredClone(RAW));
  const text = JSON.stringify(s);
  for (const secret of [PROXY_SECRET, 'proxy-user-gia', '10.9.8.7', 'example.invalid']) assert.ok(!text.includes(secret), secret);
  assert.equal(s.general.proxyConfigured, true);
  assert.equal(s.general.oddsLessThanValue, '0.50');
  assert.deepEqual(s.general.scoreList, { enable: 1, list: ['1-0'] });
  assert.equal(s.platforms[0].platform, 'Viva88Bet');
  assert.equal(s.platforms[0].delaySameGame, '9');
  assert.equal(s.pairs[0].sportBook1.selected, undefined);
  assert.deepEqual(Object.keys(s.pairs[0].sportBook2.selected), ['FT_Over']);
  assert.deepEqual(s.pairs[0].sportBook2.selected.FT_Over.lines, [0.25, 2]);
  assert.deepEqual(s.leagues.block, ['Vietnam']);
});

test('running app: attach, read, leave it running', async () => {
  const d = driver();
  const r = await run(d);
  assert.equal(r.status, 'ok');
  assert.equal(r.data.settings.general.profitMin, '-0.03');
  assert.deepEqual(d.calls, ['attach', 'read', 'detach']);
});

test('closed app: open, sign in, read, leave it running', async () => {
  const d = driver({ running: false, ready: 'login' });
  const r = await run(d);
  assert.equal(r.status, 'ok');
  assert.deepEqual(d.calls, ['launch', 'submit', 'read', 'detach']);
  assert.ok(!JSON.stringify(r).includes(PASS));
});

test('read error or missing main screen: fail, app stays open', async () => {
  const broken = driver({ readError: new Error('No handler registered') });
  const r1 = await run(broken);
  assert.equal(r1.status, 'fail');
  assert.deepEqual(broken.calls, ['attach', 'read', 'detach']);

  const slow = driver({ running: false, ready: 'login', mainScreen: false });
  const r2 = await run(slow);
  assert.equal(r2.status, 'fail');
  assert.match(r2.error, /chưa vào giao diện chính/);
  assert.deepEqual(slow.calls, ['launch', 'submit', 'detach']);
});

test('findRunningApp: skips other ports, waits for a starting app, reports an app without a port', async () => {
  const probe = async (port) => port === 5002;
  const many = await findRunningApp('C:\\x\\A.exe', { scan: async () => ({ pids: [1], ports: [5001, 5002] }), probe, waitMs: 1 });
  assert.deepEqual(many, { running: true, endpoint: 'http://127.0.0.1:5002' });

  let n = 0;
  const starting = await findRunningApp('C:\\x\\A.exe', { scan: async () => ({ pids: 1, ports: ++n < 2 ? [] : 5002 }), probe, waitMs: 1 });
  assert.equal(starting.endpoint, 'http://127.0.0.1:5002');

  assert.deepEqual(await findRunningApp('C:\\x\\A.exe', { scan: async () => ({ pids: [1], ports: [] }), probe, waitMs: 1 }), { running: true, endpoint: null });
  assert.deepEqual(await findRunningApp('C:\\x\\A.exe', { scan: async () => ({ pids: [], ports: [] }), probe }), { running: false, endpoint: null });
});

test('findRunningApp on this machine: finds the port of a real process by its path', { skip: process.platform !== 'win32' }, async () => {
  const code = `const s=require('http').createServer((q,r)=>{r.setHeader('content-type','application/json');r.end('{"webSocketDebuggerUrl":"ws://x"}')});s.listen(0,'127.0.0.1',()=>console.log(s.address().port))`;
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const port = await new Promise((r) => child.stdout.once('data', (d) => r(Number(d))));
    const found = await findRunningApp(process.execPath, { probe: async (p) => p === port });
    assert.deepEqual(found, { running: true, endpoint: `http://127.0.0.1:${port}` });
    assert.deepEqual(await findRunningApp('C:\\khong-co\\node.exe', { attempts: 1 }), { running: false, endpoint: null });
  } finally {
    child.kill();
  }
});
