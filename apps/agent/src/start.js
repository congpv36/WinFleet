import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enroll } from './enroll.js';

export const MAX_ENROLL_TRIES = 3;

export function expandEnv(s, env = process.env) {
  return String(s).replace(/%([A-Za-z0-9_]+)%/g, (m, name) => {
    const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
    return key ? env[key] : m;
  });
}

export function loadConfig(file, env = process.env) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Không đọc được file cấu hình ${file}: ${e.message}`);
  }
  const masterUrl = typeof raw.masterUrl === 'string' ? raw.masterUrl.trim() : '';
  if (!/^https?:\/\/\S+$/i.test(masterUrl)) throw new Error(`File cấu hình ${file}: "masterUrl" phải là địa chỉ http(s)://...`);
  const base = path.dirname(path.resolve(file));
  const dataDir = path.resolve(base, expandEnv(raw.dataDir || 'agent-data', env));
  if (dataDir.includes('%')) throw new Error(`File cấu hình ${file}: không hiểu "dataDir" = ${raw.dataDir}`);
  return {
    masterUrl,
    dataDir,
    playwinExe: typeof raw.playwinExe === 'string' && raw.playwinExe.trim() ? expandEnv(raw.playwinExe.trim(), env) : undefined,
    speedwinExe: typeof raw.speedwinExe === 'string' && raw.speedwinExe.trim() ? expandEnv(raw.speedwinExe.trim(), env) : undefined,
    speedwinPublicExe: typeof raw.speedwinPublicExe === 'string' && raw.speedwinPublicExe.trim() ? expandEnv(raw.speedwinPublicExe.trim(), env) : undefined,
    playwinPublicExe: typeof raw.playwinPublicExe === 'string' && raw.playwinPublicExe.trim() ? expandEnv(raw.playwinPublicExe.trim(), env) : undefined,
    runningwin2Exe: typeof raw.runningwin2Exe === 'string' && raw.runningwin2Exe.trim() ? expandEnv(raw.runningwin2Exe.trim(), env) : undefined,
    browserChannel: typeof raw.browserChannel === 'string' && raw.browserChannel.trim() ? raw.browserChannel.trim() : undefined,
  };
}

export function applyMachineConfig(cfg, env = process.env) {
  if (cfg.playwinExe && !env.OPSHUB_PLAYWIN_EXE) env.OPSHUB_PLAYWIN_EXE = cfg.playwinExe;
  if (cfg.speedwinExe && !env.OPSHUB_SPEEDWIN_EXE) env.OPSHUB_SPEEDWIN_EXE = cfg.speedwinExe;
  if (cfg.speedwinPublicExe && !env.OPSHUB_SPEEDWIN_PUBLIC_EXE) env.OPSHUB_SPEEDWIN_PUBLIC_EXE = cfg.speedwinPublicExe;
  if (cfg.playwinPublicExe && !env.OPSHUB_PLAYWIN_PUBLIC_EXE) env.OPSHUB_PLAYWIN_PUBLIC_EXE = cfg.playwinPublicExe;
  if (cfg.runningwin2Exe && !env.OPSHUB_RUNNINGWIN2_EXE) env.OPSHUB_RUNNINGWIN2_EXE = cfg.runningwin2Exe;
  if (cfg.browserChannel && !env.OPSHUB_BROWSER_CHANNEL) env.OPSHUB_BROWSER_CHANNEL = cfg.browserChannel;
}

export const isEnrolled = (dir) => fs.existsSync(path.join(dir, 'agent.json'));

export async function ensureEnrolled({ dir, masterUrl, ask, print, hostname = os.hostname() }) {
  if (isEnrolled(dir)) return true;
  print('');
  print('Máy này chưa đăng ký với Master.');
  print(`Master: ${masterUrl}`);
  print('Lấy mã enroll trên giao diện Master: trang Agent -> Thêm agent.');
  print('');
  for (let i = 1; i <= MAX_ENROLL_TRIES; i++) {
    const token = (await ask('Mã enroll: '))?.trim();
    if (token == null) return false;
    if (!token) {
      print('Chưa nhập mã enroll.');
      continue;
    }
    try {
      const cfg = await enroll({ masterUrl, token, name: hostname.slice(0, 64), dir });
      print(`Đã đăng ký với tên "${cfg.name}" do Master đặt (mã agent ${cfg.agentId.slice(0, 8)}).`);
      return true;
    } catch (e) {
      const network = e?.cause || /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(String(e?.message));
      print(network ? `Không nối được Master tại ${masterUrl}. Kiểm tra mạng hoặc địa chỉ Master.` : e.message);
      if (i < MAX_ENROLL_TRIES) print(`Thử lại (${i}/${MAX_ENROLL_TRIES}).`);
    }
  }
  print('Đăng ký không thành công. Xin mã enroll mới trên Master rồi chạy lại.');
  return false;
}
