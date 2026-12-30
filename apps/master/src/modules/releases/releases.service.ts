import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { PROTOCOL_VERSION, RELEASE_KIND, compareVersions, isVersion, safeEqualHex, sha256 } from '@opshub/shared';
import { AppError } from '../../common/app-error.js';
import type { JsonBody } from '../../common/body.js';
import { MasterConfig } from '../../config/master-config.js';
import type { Agent } from '../agents/agent.entity.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AgentsService } from '../agents/agents.service.js';
import { AgentConnections } from '../agents/connections.js';
import { AuditService } from '../audit/audit.service.js';
import { AgentStatusService } from '../jobs/agent-status.service.js';
import { KeysService } from '../keys/keys.service.js';
import type { Release } from './release.entity.js';
import { ReleasesRepository } from './releases.repository.js';
import { cleanNote, parseUpdateFile } from './update-file.js';

const IN_PROGRESS = ['draining', 'downloading', 'ready'];
const notFound = () => new AppError(404, 'release_not_found', 'Không có bản phát hành này');

export const releaseView = (r: Release) => ({
  version: r.version,
  sha256: r.sha256,
  size: r.size,
  createdAt: r.createdAt,
  builtAt: r.manifest.createdAt ?? null,
  note: r.note ?? '',
});

@Injectable()
export class ReleasesService {
  private readonly dir: string;
  private changes: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly releases: ReleasesRepository,
    private readonly agentsRepo: AgentsRepository,
    private readonly agents: AgentsService,
    private readonly status: AgentStatusService,
    private readonly connections: AgentConnections,
    private readonly keys: KeysService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {
    this.dir = path.join(config.dataDir, 'releases');
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.changes.then(fn);
    this.changes = p.catch(() => {});
    return p;
  }

  private file(version: string): string {
    return path.join(this.dir, `${version}.zip`);
  }

  private async get(version: string): Promise<Release> {
    const rel = isVersion(version) ? await this.releases.find(version) : null;
    if (!rel) throw notFound();
    return rel;
  }

  async list() {
    return (await this.releases.list()).map(releaseView);
  }

  upload(data: Buffer, noteOverride: string | undefined, actor: string) {
    const { header, zip } = parseUpdateFile(data);
    const { version } = header;
    const note = cleanNote(noteOverride ?? header.note);
    return this.exclusive(async () => {
      const existing = (await this.releases.list()).map((r) => r.version).sort(compareVersions);
      if (existing.includes(version)) throw new AppError(409, 'release_exists', `Đã có bản ${version}`);
      const newest = existing.at(-1);
      if (newest && compareVersions(version, newest) <= 0) {
        throw new AppError(409, 'version_not_newer', `Phiên bản phải lớn hơn bản mới nhất (${newest})`);
      }
      const digest = crypto.createHash('sha256').update(zip).digest('hex');
      const now = Date.now();
      const manifest = {
        kind: RELEASE_KIND,
        version,
        sha256: digest,
        size: zip.length,
        protocol: Number.isInteger(header.protocol) ? (header.protocol as number) : PROTOCOL_VERSION,
        createdAt: Number.isFinite(header.createdAt) ? (header.createdAt as number) : null,
        publishedAt: now,
      };
      await fs.mkdir(this.dir, { recursive: true });
      const tmp = this.file(version) + '.tmp';
      await fs.writeFile(tmp, zip);
      await fs.rename(tmp, this.file(version));
      await this.releases.insert({ version, sha256: digest, size: zip.length, manifest, sig: this.keys.signRelease(manifest), createdAt: now, note: note || null });
      await this.audit.write(actor, 'release.upload', { version, sha256: digest, size: zip.length, note });
      this.config.log(`Đã nhận bản agent ${version} (${(zip.length / 1024 / 1024).toFixed(1)} MB)`);
      const pruned = await this.prune();
      return { ...releaseView(await this.get(version)), pruned };
    });
  }

  private async prune(): Promise<string[]> {
    const keep = this.config.releaseKeep;
    const used = await this.releases.usedVersions();
    const all = (await this.releases.list()).map((r) => r.version).sort(compareVersions).reverse();
    const removed = all.slice(keep).filter((v) => !used.has(v));
    for (const v of removed) await this.deleteFiles(v);
    if (removed.length) {
      await this.audit.write('system', 'release.prune', { versions: removed, keep });
      this.config.log(`Tự xóa bản agent cũ: ${removed.join(', ')} (giữ ${keep} bản mới nhất + bản agent còn dùng)`);
    }
    return removed;
  }

  private async deleteFiles(version: string): Promise<void> {
    await this.releases.delete(version);
    await fs.rm(this.file(version), { force: true });
  }

  async setNote(version: string, raw: unknown, actor: string) {
    const rel = await this.get(version);
    if (typeof raw !== 'string') throw new AppError(400, 'bad_request', 'Thiếu ghi chú');
    const note = cleanNote(raw);
    await this.releases.setNote(rel.version, note || null);
    await this.audit.write(actor, 'release.note', { version: rel.version, note });
    return releaseView(await this.get(version));
  }

  remove(version: string, actor: string): Promise<void> {
    return this.exclusive(async () => {
      const rel = await this.get(version);
      if (await this.releases.isTarget(rel.version)) throw new AppError(409, 'release_in_use', 'Đang có agent cập nhật lên bản này');
      await this.deleteFiles(rel.version);
      await this.audit.write(actor, 'release.delete', { version: rel.version });
    });
  }

  rollout(version: string, body: JsonBody, actor: string) {
    return this.exclusive(async () => {
      const rel = await this.get(version);
      const all = body.all === true;
      const wanted = new Set(Array.isArray(body.agentIds) ? body.agentIds : []);
      const rows = (await this.agentsRepo.list()).filter((a) => all || wanted.has(a.id));
      if (!rows.length) throw new AppError(400, 'no_agents', 'Chưa chọn agent nào');
      const targeted: string[] = [];
      const skipped: { id: string; name: string; reason: string }[] = [];
      for (const a of rows) {
        const conn = this.connections.get(a.id);
        const newer = isVersion(a.version) && compareVersions(rel.version, a.version) <= 0;
        const reason = a.revoked ? 'revoked' : newer ? 'already_newer' : conn && !conn.selfUpdate ? 'not_supported' : null;
        if (reason) {
          if (!(all && a.revoked)) skipped.push({ id: a.id, name: a.name, reason });
          continue;
        }
        await this.setTarget(a.id, rel.version);
        await this.sendUpdate(a.id);
        targeted.push(a.id);
      }
      await this.audit.write(actor, 'release.rollout', { version: rel.version, targeted, skipped: skipped.map(({ id, reason }) => ({ id, reason })) });
      return { version: rel.version, targeted, skipped };
    });
  }

  private async setTarget(agentId: string, version: string): Promise<void> {
    await this.agentsRepo.update(agentId, { targetVersion: version, updateState: 'pending', updateError: null, updateAt: Date.now() });
  }

  private async targetedAgent(id: string): Promise<Agent & { targetVersion: string }> {
    const agent = await this.agents.get(id);
    if (!agent.targetVersion) throw new AppError(409, 'no_update', 'Agent không có lệnh cập nhật nào');
    return agent as Agent & { targetVersion: string };
  }

  async cancel(agentId: string, actor: string) {
    const agent = await this.targetedAgent(agentId);
    await this.agentsRepo.update(agent.id, { targetVersion: null, updateState: null, updateError: null, updateAt: Date.now() });
    this.connections.send(agent.id, { t: 'update_cancel', version: agent.targetVersion });
    return this.afterUpdateCommand(agent, 'cancel', actor);
  }

  async retry(agentId: string, actor: string) {
    const agent = await this.targetedAgent(agentId);
    await this.setTarget(agent.id, agent.targetVersion);
    const view = await this.afterUpdateCommand(agent, 'retry', actor);
    await this.sendUpdate(agent.id);
    return view;
  }

  private async afterUpdateCommand(agent: Agent, command: string, actor: string) {
    await this.audit.write(actor, `agent.update_${command}`, { agentId: agent.id, version: agent.targetVersion });
    return this.status.viewOne(await this.agents.get(agent.id));
  }

  private async sendUpdate(agentId: string): Promise<void> {
    if (!this.connections.isOnline(agentId)) return;
    const a = await this.agentsRepo.find(agentId);
    if (!a || a.revoked || !a.targetVersion || a.updateState === 'failed') return;
    if (isVersion(a.version) && compareVersions(a.targetVersion, a.version) <= 0) return;
    const rel = await this.releases.find(a.targetVersion);
    if (rel) this.connections.send(agentId, { t: 'update', release: rel.manifest, sig: rel.sig });
  }

  async onAgentConnected(agentId: string): Promise<void> {
    const a = await this.agentsRepo.find(agentId);
    if (!a?.targetVersion) return;
    if (isVersion(a.version) && compareVersions(a.version, a.targetVersion) >= 0) {
      if (a.updateState === 'done') return;
      await this.agentsRepo.update(agentId, { updateState: 'done', updateError: null, updateAt: Date.now() });
      await this.audit.write(`agent:${agentId}`, 'agent.updated', { version: a.version });
      this.config.log(`Agent ${a.name} đã lên bản ${a.version}`);
      return;
    }
    if (IN_PROGRESS.includes(a.updateState ?? '')) await this.agentsRepo.setUpdateState(agentId, a.targetVersion, 'pending', null);
    await this.sendUpdate(agentId);
  }

  async download(agentId: unknown, secret: unknown, version: string): Promise<{ path: string; size: number }> {
    const a = await this.agentsRepo.find(agentId);
    if (!a || typeof secret !== 'string' || !safeEqualHex(sha256(secret), a.secretHash) || a.revoked) {
      throw new AppError(401, 'unauthorized', 'Agent xác thực sai');
    }
    if (a.targetVersion !== version) throw new AppError(403, 'not_target', 'Bản này không được chỉ định cho agent');
    const rel = await this.get(version);
    const file = this.file(rel.version);
    await fs.access(file).catch(() => {
      throw notFound();
    });
    return { path: file, size: rel.size };
  }
}
