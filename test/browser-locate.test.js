// Test agent tự tìm trình duyệt (browser-locate.js) bằng máy GIẢ: file và thư mục đều giả.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locateBrowser } from '../apps/agent/src/tasks/browser-locate.js';

const ENV = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\gia\\AppData\\Local' };
const EDGE_X86 = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application';
const CHROME_USER = 'C:\\Users\\gia\\AppData\\Local\\Google\\Chrome\\Application';

/** dirs: { 'thư mục Application': ['msedge.exe', '159.0.4402.72', ...] } */
function fakeProbe(dirs) {
  const find = (p) => Object.keys(dirs).find((k) => k.toLowerCase() === p.toLowerCase());
  return {
    exists: (p) => {
      const i = p.lastIndexOf('\\');
      const d = find(p.slice(0, i));
      return !!d && dirs[d].includes(p.slice(i + 1));
    },
    listDir: (p) => dirs[find(p)] ?? [],
  };
}
const locate = (dirs, env = ENV) => locateBrowser({ env, platform: 'win32', probe: fakeProbe(dirs) });

test('có Edge và Chrome: chọn Edge, phiên bản lớn nhất trong thư mục; Chrome vào others', () => {
  const r = locate({
    [EDGE_X86]: ['msedge.exe', '159.0.4402.72', '159.0.4402.78', '99.0.1.1', 'SetupMetrics'],
    [CHROME]: ['chrome.exe', '159.0.8154.113'],
  });
  assert.equal(r.channel, 'msedge');
  assert.equal(r.name, 'Microsoft Edge');
  assert.equal(r.path, `${EDGE_X86}\\msedge.exe`);
  assert.equal(r.version, '159.0.4402.78', 'so số, không so chữ (159 > 99)');
  assert.equal(r.source, 'auto');
  assert.deepEqual(r.others.map((o) => [o.channel, o.version]), [['chrome', '159.0.8154.113']]);
});

test('không có Edge: dùng Chrome (kể cả Chrome cài riêng cho user)', () => {
  const r = locate({ [CHROME_USER]: ['chrome.exe', '158.0.1.2'] });
  assert.equal(r.channel, 'chrome');
  assert.equal(r.path, `${CHROME_USER}\\chrome.exe`);
  assert.deepEqual(r.others, []);
});

test('thư mục còn mà thiếu file exe (gỡ dở) thì không tính', () => {
  const r = locate({ [EDGE_X86]: ['159.0.4402.78'], [CHROME]: ['chrome.exe'] });
  assert.equal(r.channel, 'chrome');
  assert.equal(r.version, null, 'không có thư mục phiên bản thì version null');
});

test('không có trình duyệt nào: báo lỗi tiếng Việt rõ ràng', () => {
  const r = locate({});
  assert.equal(r.channel, null);
  assert.match(r.error, /Máy chưa cài Microsoft Edge hoặc Google Chrome/);
});

test('cấu hình tay: đúng thì dùng; trình duyệt cấu hình không có thì báo lỗi, không đổi sang trình duyệt khác; channel lạ bị từ chối', () => {
  const dirs = { [EDGE_X86]: ['msedge.exe', '159.0.0.1'], [CHROME]: ['chrome.exe', '158.0.0.1'] };
  const ok = locate(dirs, { ...ENV, OPSHUB_BROWSER_CHANNEL: 'chrome' });
  assert.equal(ok.channel, 'chrome');
  assert.equal(ok.source, 'config');

  const missing = locate({ [EDGE_X86]: ['msedge.exe'] }, { ...ENV, OPSHUB_BROWSER_CHANNEL: 'chrome' });
  assert.equal(missing.channel, null, 'không tự đổi sang Edge');
  assert.match(missing.error, /Máy chưa cài Google Chrome \(đặt trong browserChannel/);

  const bad = locate(dirs, { ...ENV, OPSHUB_BROWSER_CHANNEL: 'firefox' });
  assert.equal(bad.channel, null);
  assert.match(bad.error, /browserChannel "firefox" không hỗ trợ/);
});

test('ngoài Windows: dùng channel cấu hình (mặc định msedge), để playwright tự tìm', () => {
  const r = locateBrowser({ env: {}, platform: 'linux', probe: fakeProbe({}) });
  assert.equal(r.channel, 'msedge');
});

test('chạy thật trên máy này (chỉ Windows): không lỗi', { skip: process.platform !== 'win32' }, () => {
  const r = locateBrowser({ env: { ...process.env, OPSHUB_BROWSER_CHANNEL: '' } });
  assert.ok(r.channel === null || ['msedge', 'chrome'].includes(r.channel), JSON.stringify(r));
});
