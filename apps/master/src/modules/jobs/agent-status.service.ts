import { Injectable } from '@nestjs/common';
import { UPDATE_BUSY_STATES } from '@opshub/shared';
import { AppError } from '../../common/app-error.js';
import type { Agent } from '../agents/agent.entity.js';
import { AgentConnections } from '../agents/connections.js';
import { JobsRepository } from './jobs.repository.js';
import { findTask } from './steps.js';

type Typed = { type: string };
const isUpdating = (agent: Agent) => UPDATE_BUSY_STATES.includes(agent.updateState ?? '');

@Injectable()
export class AgentStatusService {
  constructor(
    private readonly connections: AgentConnections,
    private readonly jobs: JobsRepository,
  ) {}

  capabilityError(agent: Agent, steps: Typed[]): AppError | null {
    const missing = [...new Set(steps.map((x) => x.type).filter((t) => !agent.capabilities.includes(t)))];
    if (!missing.length) return null;
    return new AppError(409, 'unsupported_by_agent', `Agent chưa hỗ trợ: ${missing.map((t) => findTask(t)?.title ?? t).join(', ')}`);
  }

  readyError(agent: Agent, steps: Typed[], active: Map<string, number>): AppError | null {
    if (!this.connections.isOnline(agent.id)) return new AppError(409, 'agent_offline', 'Agent đang offline');
    if (active.get(agent.id)) return new AppError(409, 'agent_busy', 'Agent đang bận, chờ xong việc hiện tại');
    if (isUpdating(agent)) return new AppError(409, 'agent_updating', 'Agent đang cập nhật phiên bản mới');
    return this.capabilityError(agent, steps);
  }

  view(a: Agent, active: Map<string, number>) {
    const conn = this.connections.get(a.id);
    const activeJobs = active.get(a.id) ?? 0;
    return {
      id: a.id,
      name: a.name,
      hostname: a.hostname,
      platform: a.platform,
      version: a.version,
      capabilities: a.capabilities,
      online: !!conn,
      lastSeen: a.lastSeen,
      createdAt: a.createdAt,
      revoked: a.revoked,
      activeJobs,
      idle: !!conn && !a.revoked && !activeJobs && !isUpdating(a),
      selfUpdate: conn ? conn.selfUpdate : null,
      targetVersion: a.targetVersion,
      updateState: a.updateState,
      updateError: a.updateError,
      updateAt: a.updateAt,
      playwin: a.apps?.playwin ?? null,
      browser: a.apps?.browser ?? null,
      health: a.health,
      lastCrash: a.lastCrash,
    };
  }

  async viewOne(agent: Agent) {
    return this.view(agent, await this.jobs.activeCounts());
  }
}
