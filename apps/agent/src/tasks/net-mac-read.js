import os from 'node:os';

const ZERO_MAC = '00:00:00:00:00:00';

export const netMacRead = {
  type: 'net.mac.read',
  timeoutMs: 15_000,

  async run(params, ctx) {
    const nics = (ctx?.networkInterfaces ?? os.networkInterfaces)();
    const filter = params.nameFilter ? new RegExp(params.nameFilter, 'i') : null;

    const byName = new Map();
    for (const [name, addrs] of Object.entries(nics)) {
      if (filter && !filter.test(name)) continue;
      for (const a of addrs ?? []) {
        if (!a.mac || a.mac === ZERO_MAC) continue;
        if (a.internal && !params.includeInternal) continue;
        const entry = byName.get(name) ?? { name, mac: a.mac.toLowerCase(), ipv4: [], internal: !!a.internal };
        if (a.family === 'IPv4' || a.family === 4) entry.ipv4.push(a.address);
        byName.set(name, entry);
      }
    }
    const adapters = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));

    const data = { host: os.hostname(), collectedAt: Date.now(), adapters };
    if (params.expect) {
      const have = new Set(adapters.map((a) => a.mac));
      const missing = params.expect.filter((m) => !have.has(m));
      data.expect = params.expect;
      data.missing = missing;
      data.verdict = missing.length === 0 ? 'PASS' : 'FAIL';
      if (missing.length) {
        return { status: 'fail', data, error: `Thiếu MAC mong đợi: ${missing.join(', ')}` };
      }
    }
    return { status: 'ok', data };
  },
};
