import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import type { JsonBody } from '../../common/body.js';
import { isUniqueViolation } from '../../common/error.filter.js';
import { cleanText, isUuid } from '../../common/text.js';
import { AgentsService } from '../agents/agents.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AgentStatusService } from '../jobs/agent-status.service.js';
import { JobsRepository } from '../jobs/jobs.repository.js';
import { JobsService } from '../jobs/jobs.service.js';
import { validateSteps } from '../jobs/steps.js';
import { Workflow } from './workflow.entity.js';

@Injectable()
export class WorkflowsService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly agents: AgentsService,
    private readonly status: AgentStatusService,
    private readonly jobsRepo: JobsRepository,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<Workflow[]> {
    return this.ds.manager.find(Workflow, { order: { name: 'ASC' } });
  }

  private async find(id: unknown): Promise<Workflow | null> {
    return isUuid(id) ? this.ds.manager.findOneBy(Workflow, { id }) : null;
  }

  async save(id: string | null, body: JsonBody, actor: string): Promise<Workflow> {
    const name = cleanText(body.name, 60);
    if (!name) throw new AppError(400, 'invalid_name', 'Tên mẫu cần 1-60 ký tự');
    const steps = validateSteps(body.steps, { withSecrets: false });
    const old = id ? await this.find(id) : null;
    if (id && !old) throw new AppError(404, 'workflow_not_found', 'Không tìm thấy mẫu');
    const now = Date.now();
    const row = { id: old?.id ?? crypto.randomUUID(), name, steps, createdAt: old?.createdAt ?? now, updatedAt: now };
    try {
      if (old) await this.ds.manager.update(Workflow, { id: old.id }, { name, steps: steps as object[], updatedAt: now });
      else await this.ds.manager.insert(Workflow, { ...row, steps: steps as object[] });
    } catch (e) {
      throw isUniqueViolation(e) ? new AppError(409, 'name_taken', 'Đã có mẫu cùng tên') : e;
    }
    await this.audit.write(actor, old ? 'workflow.update' : 'workflow.create', { id: row.id, name });
    return (await this.find(row.id)) ?? row;
  }

  async remove(id: string, actor: string): Promise<void> {
    const row = await this.find(id);
    if (!row) throw new AppError(404, 'workflow_not_found', 'Không tìm thấy mẫu');
    await this.ds.manager.delete(Workflow, { id: row.id });
    await this.audit.write(actor, 'workflow.delete', { id: row.id });
  }

  async dispatch(body: JsonBody, actor: string) {
    const agent = await this.agents.requireActive(body.agentId);
    const notReady = this.status.readyError(agent, [], await this.jobsRepo.activeCounts());
    if (notReady) throw notReady;
    const steps = validateSteps(body.steps, { withSecrets: true });
    const workflow = await this.find(body.workflowId);
    const name = cleanText(body.name, 60) || workflow?.name || `Đợt ${new Date().toLocaleString('vi-VN')}`;
    return this.jobs.createBatch({ agentId: agent.id, name, steps, actor, workflowId: workflow?.id ?? null });
  }
}
