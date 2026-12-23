// Test agent tự tìm PlayWin (playwin-locate.js) bằng máy GIẢ: Registry, shortcut, tiến trình, ổ đĩa đều giả.
// Có thêm một test chạy thật trên Windows nhưng không giả định máy test có PlayWin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locatePlaywin, parseDisplayIcon, folderCandidates } from '../apps/agent/src/tasks/playwin-locate.js';

const ENV = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\gia\\AppData\\Local' };
const PW = (product = 'PlayWin', version = '1.6.2.0') => ({ product, version });

/**
 * Máy giả. files: { 'đường dẫn': {product, version} } là các file có thật trên máy giả.
 * scan: phần PowerShell trả (registry/shortcut/running); info tự sinh từ files như PowerShell thật.
 */
function fakeMachine({ files = {}, registry = [], shortcut = [], running = [], drives = ['C:\\'], scanFails = false } = {}) {
  const has = (p) => Object.keys(files).find((k) => k.toLowerCase() === String(p).toLowerCase());
  const calls = { scan: 0, extra: null };
  return {
    calls,
    probe: {
      exists: (p) => !!has(p),
      driveExists: (d) => drives.includes(d),
      scan: async (extra) => {
        calls.scan++;
        calls.extra = extra;
        if (scanFails) return null;
        const info = Object.entries(files).map(([path, v]) => ({ path, ...v }));
        return { registry, shortcut, running, info };
      },
    },
  };
}
const locate = (m, env = ENV) => locatePlaywin({ env, platform: 'win32', probe: m.probe });

test('parseDisplayIcon: tách đường dẫn khỏi ",0" và dấu nháy', () => {
  assert.equal(parseDisplayIcon('C:\\PlayWin\\PlayWin.exe,0'), 'C:\\PlayWin\\PlayWin.exe');
  assert.equal(parseDisplayIcon('"C:\\Program Files\\PlayWin\\PlayWin.exe",0'), 'C:\\Program Files\\PlayWin\\PlayWin.exe');
  assert.equal(parseDisplayIcon('"D:\\x y\\PlayWin.exe"'), 'D:\\x y\\PlayWin.exe');
  assert.equal(parseDisplayIcon('D:\\PlayWin\\PlayWin.exe, -101'), 'D:\\PlayWin\\PlayWin.exe');
  assert.equal(parseDisplayIcon(''), '');
  assert.equal(parseDisplayIcon(undefined), '');
});

test('folderCandidates: X:\\PlayWin trên các ổ đang có + Program Files + LOCALAPPDATA\\Programs', () => {
  const list = folderCandidates(ENV, (d) => ['C:\\', 'E:\\'].includes(d));
  assert.deepEqual(list, [
    'C:\\PlayWin\\PlayWin.exe',
    'E:\\PlayWin\\PlayWin.exe',
    'C:\\Program Files\\PlayWin\\PlayWin.exe',
    'C:\\Program Files (x86)\\PlayWin\\PlayWin.exe',
    'C:\\Users\\gia\\AppData\\Local\\Programs\\PlayWin\\PlayWin.exe',
  ]);
});

test('ưu tiên Registry > shortcut > đang chạy > thư mục; bản khác ghi vào others', async () => {
  const m = fakeMachine({
    drives: ['C:\\', 'D:\\'],
    files: {
      'D:\\Apps\\PW\\PlayWin.exe': PW('PlayWin', '1.7.0.0'),
      'E:\\Tam\\PlayWin.exe': PW(),
      'F:\\Chay\\PlayWin.exe': PW(),
      'D:\\PlayWin\\PlayWin.exe': PW('PlayWin', '1.5.0.0'),
    },
    registry: [{ icon: '"D:\\Apps\\PW\\PlayWin.exe",0', location: '' }],
    shortcut: ['E:\\Tam\\PlayWin.exe'],
    running: ['F:\\Chay\\PlayWin.exe'],
  });
  const r = await locate(m);
  assert.equal(r.path, 'D:\\Apps\\PW\\PlayWin.exe');
  assert.equal(r.source, 'registry');
  assert.equal(r.version, '1.7.0.0');
  assert.deepEqual(
    r.others.map((o) => [o.source, o.path]),
    [
      ['shortcut', 'E:\\Tam\\PlayWin.exe'],
      ['running', 'F:\\Chay\\PlayWin.exe'],
      ['folder', 'D:\\PlayWin\\PlayWin.exe'],
    ],
  );
  assert.equal(m.calls.scan, 1, 'chỉ gọi PowerShell một lần');
  assert.ok(m.calls.extra.includes('D:\\PlayWin\\PlayWin.exe'), 'gửi thư mục thường gặp cho PowerShell đọc thông tin file');
});

test('không có Registry thì dùng shortcut; trùng đường dẫn khác hoa thường chỉ tính một', async () => {
  const m = fakeMachine({
    files: { 'C:\\PlayWin\\PlayWin.exe': PW() },
    shortcut: ['c:\\playwin\\PLAYWIN.EXE'],
  });
  const r = await locate(m);
  assert.equal(r.source, 'shortcut');
  assert.deepEqual(r.others, [], 'thư mục C:\\PlayWin là cùng file, không tính là bản thứ hai');
});

test('InstallLocation dùng được khi DisplayIcon trống', async () => {
  const m = fakeMachine({ files: { 'G:\\Game\\PlayWin\\PlayWin.exe': PW() }, registry: [{ icon: '', location: 'G:\\Game\\PlayWin\\' }] });
  const r = await locate(m);
  assert.equal(r.path, 'G:\\Game\\PlayWin\\PlayWin.exe');
  assert.equal(r.source, 'registry');
});

test('loại file sai tên hoặc ProductName khác PlayWin, ghi lý do; không còn gì thì không thấy', async () => {
  const m = fakeMachine({
    drives: [],
    files: { 'C:\\X\\Launcher.exe': PW(), 'C:\\Y\\PlayWin.exe': PW('Trojan Gia') },
    registry: [{ icon: 'C:\\X\\Launcher.exe,0' }],
    shortcut: ['C:\\Y\\PlayWin.exe', 'C:\\Z\\PlayWin.exe'],
  });
  const r = await locate(m);
  assert.equal(r.path, null);
  assert.match(r.error, /Không tìm thấy PlayWin trên máy này \(đã tìm: Registry, shortcut, tiến trình đang chạy, thư mục thường gặp\)/);
  assert.match(r.error, /playwinExe/);
  const reasons = Object.fromEntries(r.searched.map((s) => [s.path, s.reason]));
  assert.match(reasons['C:\\X\\Launcher.exe'], /không phải PlayWin\.exe/);
  assert.match(reasons['C:\\Y\\PlayWin.exe'], /ProductName là "Trojan Gia"/);
  assert.equal(reasons['C:\\Z\\PlayWin.exe'], 'không có file');
});

test('cấu hình tay đúng thì dùng ngay; sai thì báo lỗi, KHÔNG tự tìm bản khác', async () => {
  const files = { 'H:\\Rieng\\PlayWin.exe': PW('PlayWin', '1.6.0.0'), 'C:\\PlayWin\\PlayWin.exe': PW() };
  const ok = await locate(fakeMachine({ files }), { ...ENV, OPSHUB_PLAYWIN_EXE: 'H:\\Rieng\\PlayWin.exe' });
  assert.deepEqual(ok, { path: 'H:\\Rieng\\PlayWin.exe', source: 'config', version: '1.6.0.0', others: [] });

  const bad = await locate(fakeMachine({ files }), { ...ENV, OPSHUB_PLAYWIN_EXE: 'H:\\Sai\\PlayWin.exe' });
  assert.equal(bad.path, null, 'không chuyển sang C:\\PlayWin dù có sẵn');
  assert.match(bad.error, /Đường dẫn PlayWin trong cấu hình không tồn tại: H:\\Sai\\PlayWin\.exe/);
});

test('PowerShell lỗi/hết giờ: vẫn tìm thấy ở thư mục thường gặp (chưa đọc được phiên bản)', async () => {
  const m = fakeMachine({ scanFails: true, drives: ['C:\\', 'D:\\'], files: { 'D:\\PlayWin\\PlayWin.exe': PW() } });
  const r = await locate(m);
  assert.equal(r.path, 'D:\\PlayWin\\PlayWin.exe');
  assert.equal(r.source, 'folder');
  assert.equal(r.version, null);
});

test('ngoài Windows: trả không thấy, không gọi gì', async () => {
  const m = fakeMachine({ files: { 'C:\\PlayWin\\PlayWin.exe': PW() } });
  const r = await locatePlaywin({ env: ENV, platform: 'linux', probe: m.probe });
  assert.equal(r.path, null);
  assert.equal(m.calls.scan, 0);
});

test('chạy thật trên máy này (chỉ Windows): không lỗi, trả trong 15 giây', { skip: process.platform !== 'win32' }, async () => {
  const t0 = Date.now();
  const r = await locatePlaywin({ env: { ...process.env, OPSHUB_PLAYWIN_EXE: '' } });
  assert.ok(Date.now() - t0 < 15_000);
  assert.ok(r.path === null || /playwin\.exe$/i.test(r.path), JSON.stringify(r));
  assert.ok(Array.isArray(r.others));
});
