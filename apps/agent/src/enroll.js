import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtinTasks } from './tasks/index.js';
import { AGENT_VERSION } from './version.js';

/** Đăng ký agent với Master bằng mã dùng một lần, lưu danh tính vào <dir>/agent.json. */
export async function enroll({ masterUrl, token, name, dir }) {
  const res = await fetch(new URL('/api/enroll', masterUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      token,
      name,
      hostname: os.hostname(),
      platform: process.platform,
      version: AGENT_VERSION,
      capabilities: Object.keys(builtinTasks),
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Enroll thất bại (${res.status}): ${body.message ?? body.error ?? 'không rõ'}`);

  const config = {
    masterUrl,
    agentId: body.agentId,
    secret: body.secret,
    masterPublicKey: body.masterPublicKey,
  };
  fs.mkdirSync(dir, { recursive: true });
  // Ghi quyền 0600 (trên Windows quyền do ACL của thư mục quyết định; xem README mục bảo mật).
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify(config, null, 2), { mode: 0o600 });
  // Tên agent do Master đặt (Master cũ không trả tên).
  return { ...config, name: body.name ?? name };
}
