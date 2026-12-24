import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtinTasks } from './tasks/index.js';
import { AGENT_VERSION } from './version.js';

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
  fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify(config, null, 2), { mode: 0o600 });
  return { ...config, name: body.name ?? name };
}
