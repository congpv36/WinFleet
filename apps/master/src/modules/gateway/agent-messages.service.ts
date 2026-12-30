import { Injectable } from '@nestjs/common';
import { cleanText, isUuid } from '../../common/text.js';
import { MasterConfig } from '../../config/master-config.js';
import { cleanApps, cleanCrash, cleanHealth, healthErrors } from '../agents/agent-reports.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AuditService } from '../audit/audit.service.js';
import { JobsService } from '../jobs/jobs.service.js';

export type AgentMessage = Record<string, unknown> & { t?: unknown };
type Reply = (message: object) => void;

const UPDATE_REPORTS = ['draining', 'downloading', 'ready', 'failed'];

@Injectable()
export class AgentMessagesService {
  constructor(
    private readonly agents: AgentsRepository,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {}

  async handle(agentId: string, msg: AgentMessage, reply: Reply): Promise<void> {
    switch (msg.t) {
      case 'hb':
        return this.agents.update(agentId, { lastSeen: Date.now() });
      case 'ack':
        if (isUuid(msg.jobId)) await this.jobs.acknowledge(agentId, msg.jobId);
        return;
      case 'result':
        if (typeof msg.jobId !== 'string') return;
        if (isUuid(msg.jobId)) await this.jobs.saveResult(agentId, msg.jobId, msg);
        return reply({ t: 'result_ack', jobId: msg.jobId });
      case 'update_status':
        return this.updateStatus(agentId, msg);
      case 'apps': {
        const apps = cleanApps(msg.apps);
        if (apps) await this.agents.mergeApps(agentId, apps);
        return;
      }
      case 'health':
        return this.health(agentId, msg);
      case 'crash':
        return this.crash(agentId, msg);
    }
  }

  private async updateStatus(agentId: string, msg: AgentMessage): Promise<void> {
    const { state, version } = msg;
    if (typeof version !== 'string' || typeof state !== 'string' || !UPDATE_REPORTS.includes(state)) return;
    const error = state === 'failed' ? cleanText(msg.error, 300) || 'Không rõ lỗi' : null;
    if (!(await this.agents.setUpdateState(agentId, cleanText(version, 32), state, error))) return;
    if (state !== 'failed' && state !== 'ready') return;
    await this.audit.write(`agent:${agentId}`, `agent.update_${state}`, { version, error });
    this.config.log(`Agent ${agentId.slice(0, 8)}: cập nhật ${version} -> ${state}${error ? ` (${error})` : ''}`);
  }

  private async health(agentId: string, msg: AgentMessage): Promise<void> {
    const health = cleanHealth(msg.health);
    const agent = health && (await this.agents.find(agentId));
    if (!agent) return;
    await this.agents.update(agentId, { health });
    const before = healthErrors(agent.health);
    const now = healthErrors(health);
    if (now.length && now.join() !== before.join()) {
      const errors = health.checks.filter((c) => c.level === 'error').map(({ id, value, msg: text }) => ({ id, value, msg: text }));
      await this.audit.write(`agent:${agentId}`, 'agent.health_error', { errors });
      this.config.log(`Agent ${agent.name}: máy có lỗi ${now.join(', ')}`);
    } else if (!now.length && before.length) {
      await this.audit.write(`agent:${agentId}`, 'agent.health_ok', { fixed: before });
    }
  }

  private async crash(agentId: string, msg: AgentMessage): Promise<void> {
    const crash = cleanCrash(msg.crash);
    const agent = crash && (await this.agents.find(agentId));
    if (!agent || agent.lastCrash?.at === crash.at) return;
    await this.agents.update(agentId, { lastCrash: crash });
    await this.audit.write(`agent:${agentId}`, 'agent.crash', crash);
    this.config.log(`Agent ${agent.name} đã sập lúc ${new Date(crash.at).toLocaleString('vi-VN')}: ${crash.message}`);
  }
}
