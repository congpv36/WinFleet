import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CLOSE, PROTOCOL_VERSION, TASK_CATALOG, randomToken, sha256 } from '@opshub/shared';
import { AppError } from '../../common/app-error.js';
import { DomainEvents } from '../../common/domain-events.js';
import { isUniqueViolation } from '../../common/error.filter.js';
import { cleanText } from '../../common/text.js';
import { MasterConfig } from '../../config/master-config.js';
import { AuditService } from '../audit/audit.service.js';
import { KeysService } from '../keys/keys.service.js';
import type { Agent } from './agent.entity.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentConnections } from './connections.js';

const nameTakenError = (name: string, hint = '') => new AppError(409, 'agent_name_taken', `Đã có agent tên "${name}"${hint}`);

export const cleanCapabilities = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && Object.hasOwn(TASK_CATALOG, c)))] : [];

@Injectable()
export class AgentsService {
  constructor(
    private readonly agents: AgentsRepository,
    private readonly connections: AgentConnections,
    private readonly keys: KeysService,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
    private readonly config: MasterConfig,
  ) {}

  async get(id: unknown): Promise<Agent> {
    const agent = await this.agents.find(id);
    if (!agent) throw new AppError(404, 'agent_not_found', 'Không tìm thấy agent');
    return agent;
  }

  async requireActive(id: unknown): Promise<Agent> {
    const agent = await this.get(id);
    if (agent.revoked) throw new AppError(409, 'agent_revoked', 'Agent đã bị thu hồi');
    return agent;
  }

  async createToken(rawName: unknown, rawTtl: unknown, actor: string) {
    const ttlMin = Number.isInteger(rawTtl) && (rawTtl as number) >= 1 && (rawTtl as number) <= 1440 ? (rawTtl as number) : 15;
    const name = cleanText(rawName);
    if (!name) throw new AppError(400, 'invalid_agent_name', 'Cần đặt tên agent (1-64 ký tự)');
    if (await this.agents.nameTaken(name)) throw nameTakenError(name);
    const token = randomToken(24);
    const now = Date.now();
    const expiresAt = now + ttlMin * 60_000;
    await this.agents.insertToken({ tokenHash: sha256(token), label: name, createdAt: now, expiresAt });
    await this.audit.write(actor, 'enroll_token.create', { label: name, ttlMin });
    return { token, expiresAt, name };
  }

  async enroll(body: Record<string, unknown>) {
    if (typeof body.token !== 'string' || body.token.length < 16) {
      throw new AppError(400, 'bad_request', 'Mã enroll sai (thiếu hoặc quá ngắn)');
    }
    const tokenHash = sha256(body.token);
    const id = crypto.randomUUID();
    const secret = randomToken(32);
    let name = '';
    const taken = () => nameTakenError(name, '. Tạo mã mới với tên khác trên Master.');
    try {
      await this.agents.transaction(async (em) => {
        const tok = await this.agents.lockToken(tokenHash, em);
        if (!tok || tok.usedAt || tok.expiresAt <= Date.now()) {
          throw new AppError(401, 'invalid_token', 'Mã enroll sai, đã dùng hoặc hết hạn');
        }
        name = tok.label;
        if (await this.agents.nameTaken(name, em)) throw taken();
        await this.agents.useToken(tokenHash, em);
        await this.agents.insert(
          {
            id,
            name,
            secretHash: sha256(secret),
            hostname: cleanText(body.hostname, 128),
            platform: cleanText(body.platform, 32),
            version: cleanText(body.version, 32),
            capabilities: cleanCapabilities(body.capabilities),
            createdAt: Date.now(),
          },
          em,
        );
        await this.audit.write('enroll', 'agent.enroll', { agentId: id, name }, em);
      });
    } catch (e) {
      throw isUniqueViolation(e) ? taken() : e;
    }
    this.config.log(`Agent mới: ${name} (${id.slice(0, 8)})`);
    return { agentId: id, secret, masterPublicKey: this.keys.publicKey, protocol: PROTOCOL_VERSION, name };
  }

  async revoke(id: string, actor: string): Promise<void> {
    const agent = await this.get(id);
    await this.agents.update(agent.id, { revoked: true });
    this.connections.close(agent.id, CLOSE.REVOKED, 'revoked');
    await this.audit.write(actor, 'agent.revoke', { agentId: agent.id });
    await this.events.emit('agent.revoked', { agentId: agent.id });
  }

  async alertLongOffline(): Promise<void> {
    const { offlineAlertMs, startedAt, log } = this.config;
    const now = Date.now();
    if (now - startedAt < offlineAlertMs) return;
    for (const a of await this.agents.offlineSince(now - offlineAlertMs)) {
      if (this.connections.isOnline(a.id)) continue;
      await this.agents.update(a.id, { offlineAlert: now });
      await this.audit.write(`agent:${a.id}`, 'agent.offline_long', { minutes: Math.round((now - a.lastSeen!) / 60_000) });
      log(`Agent ${a.name} mất kết nối quá ${Math.round(offlineAlertMs / 60_000)} phút`);
    }
  }
}
