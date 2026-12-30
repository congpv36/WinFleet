import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { splitSecretParams, validateParams } from '@opshub/shared';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../common/app-error.js';
import { cleanText } from '../../common/text.js';
import { MasterConfig } from '../../config/master-config.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AgentsService } from '../agents/agents.service.js';
import { AgentConnections } from '../agents/connections.js';
import { AuditService } from '../audit/audit.service.js';
import { KeysService } from '../keys/keys.service.js';
import { AgentStatusService } from './agent-status.service.js';
import { DONE_STATUSES, type Job } from './job.entity.js';
import { JobSecrets } from './job-secrets.js';
import { JobsRepository } from './jobs.repository.js';
import { type Step, findTask } from './steps.js';

const LOST_SECRET = 'Master đã khởi động lại nên không còn mật khẩu của job này; hãy giao lại job';
const SECRET_GRACE_MS = 60_000;
const DAY_MS = 86_400_000;

export interface BatchInput {
  agentId: string;
  name: string;
  steps: Step[];
  actor: string;
  workflowId?: string | null;
  scheduleId?: string | null;
}

export const jobView = (j: Job) => ({
  id: j.id,
  agentId: j.agentId,
  type: j.type,
  params: j.params,
  status: j.status,
  result: j.result,
  error: j.error,
  createdBy: j.createdBy,
  createdAt: j.createdAt,
  expiresAt: j.expiresAt,
  sentAt: j.sentAt,
  startedAt: j.startedAt,
  finishedAt: j.finishedAt,
  batchId: j.batchId,
  batchName: j.batch?.name ?? null,
  scheduleId: j.batch?.scheduleId ?? null,
});

@Injectable()
export class JobsService {
  constructor(
    private readonly jobs: JobsRepository,
    private readonly agentsRepo: AgentsRepository,
    private readonly agents: AgentsService,
    private readonly status: AgentStatusService,
    private readonly connections: AgentConnections,
    private readonly secrets: JobSecrets,
    private readonly keys: KeysService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {}

  async get(id: string) {
    const job = await this.jobs.find(id);
    if (!job) throw new AppError(404, 'job_not_found', 'Không tìm thấy job');
    return jobView(job);
  }

  async create(body: { agentId?: unknown; type?: unknown; params?: unknown; ttlSec?: unknown }, actor: string) {
    const agent = await this.agents.requireActive(body.agentId);
    const v = findTask(body.type) ? validateParams(body.type, body.params) : ({ ok: false, error: `loại tác vụ không được hỗ trợ: ${cleanText(body.type, 60)}` } as const);
    if (!v.ok) throw new AppError(400, 'invalid_job', v.error);
    const type = body.type as string;
    if (this.status.capabilityError(agent, [{ type }])) {
      throw new AppError(409, 'unsupported_by_agent', 'Agent chưa hỗ trợ loại tác vụ này');
    }
    const ttl = body.ttlSec as number;
    const ttlSec = Number.isInteger(ttl) && ttl >= 1 && ttl <= 86400 ? ttl : this.config.defaultJobTtlSec;
    const [id] = await this.insertAll(agent.id, [{ type, params: v.params }], { ttlSec, batchId: null, actor });
    await this.send(agent.id, [id]);
    return this.get(id);
  }

  async createBatch(input: BatchInput, prepare?: (em: EntityManager, batchId: string) => Promise<void>) {
    const { agentId, name, steps, actor } = input;
    const batchId = crypto.randomUUID();
    const jobIds = await this.insertAll(agentId, steps, { ttlSec: this.config.defaultJobTtlSec, batchId, actor }, async (em) => {
      const agent = await this.agentsRepo.lock(agentId, em);
      if (!agent) throw new AppError(404, 'agent_not_found', 'Không tìm thấy agent');
      if (agent.revoked) throw new AppError(409, 'agent_revoked', 'Agent đã bị thu hồi');
      const blocked = this.status.readyError(agent, steps, await this.jobs.activeCounts(em));
      if (blocked) throw blocked;
      await prepare?.(em, batchId);
      await this.jobs.insertBatch(
        { id: batchId, name, workflowId: input.workflowId ?? null, scheduleId: input.scheduleId ?? null, agentId, createdAt: Date.now() },
        em,
      );
      await this.audit.write(actor, 'batch.create', { batchId, agentId, name, steps: steps.map((x) => x.type) }, em);
    });
    await this.send(agentId, jobIds);
    return { batchId, name, jobs: (await this.jobs.findMany(jobIds)).map(jobView) };
  }

  private async insertAll(
    agentId: string,
    steps: Step[],
    o: { ttlSec: number; batchId: string | null; actor: string },
    before?: (em: EntityManager) => Promise<void>,
  ): Promise<string[]> {
    const ids = steps.map(() => crypto.randomUUID() as string);
    try {
      await this.jobs.transaction(async (em) => {
        await before?.(em);
        for (const [i, { type, params }] of steps.entries()) {
          const { publicParams, secrets } = splitSecretParams(type, params);
          const now = Date.now();
          this.secrets.set(ids[i], secrets);
          await this.jobs.insert(
            { id: ids[i], agentId, type, params: publicParams as object, status: 'queued', createdAt: now, createdBy: o.actor, expiresAt: now + o.ttlSec * 1000, batchId: o.batchId },
            em,
          );
          await this.audit.write(o.actor, 'job.create', { jobId: ids[i], agentId, type, batchId: o.batchId }, em);
        }
      });
    } catch (e) {
      for (const id of ids) this.secrets.delete(id);
      throw e;
    }
    return ids;
  }

  private async send(agentId: string, ids: string[]): Promise<void> {
    if (!this.connections.isOnline(agentId)) return;
    for (const job of await this.jobs.findMany(ids)) await this.sendJob(job);
  }

  async dispatchPending(agentId: string): Promise<void> {
    for (const job of await this.jobs.pending(agentId)) await this.sendJob(job);
  }

  private async sendJob(row: Job): Promise<void> {
    const secrets = this.secrets.get(row.id);
    if (findTask(row.type)?.secretParams?.length && !secrets) {
      if (await this.jobs.finish(row.id, row.agentId, { status: 'fail', result: null, error: LOST_SECRET, startedAt: Date.now() })) {
        await this.audit.write('master', 'job.result', { jobId: row.id, status: 'fail', reason: 'lost_secret' });
        this.config.log(`Job ${row.id.slice(0, 8)} (${row.type}) -> fail (mất tham số bí mật)`);
      }
      return;
    }
    const job = {
      id: row.id,
      agentId: row.agentId,
      type: row.type,
      params: { ...row.params, ...secrets },
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
    };
    if (this.connections.send(row.agentId, { t: 'job', job, sig: this.keys.signJob(job) })) await this.jobs.markSent(row.id);
  }

  async acknowledge(agentId: string, jobId: string): Promise<void> {
    await this.jobs.markRunning(jobId, agentId);
  }

  async saveResult(agentId: string, jobId: string, msg: Record<string, unknown>): Promise<void> {
    if (!DONE_STATUSES.includes(msg.status as string)) return;
    const status = msg.status as string;
    const at = msg.startedAt as number;
    const now = Date.now();
    const job = await this.jobs.finish(jobId, agentId, {
      status,
      result: msg.data ?? null,
      error: msg.error ? cleanText(msg.error, 500) : null,
      startedAt: Number.isFinite(at) && at > 0 && at < now + DAY_MS ? at : now,
    });
    if (!job) return;
    this.secrets.delete(jobId);
    await this.audit.write(`agent:${agentId}`, 'job.result', { jobId, status });
    this.config.log(`Job ${jobId.slice(0, 8)} (${job.type}) -> ${status}`);
  }

  async clearFinished(actor: string) {
    const deleted = await this.jobs.clearFinished();
    await this.audit.write(actor, 'jobs.clear', { deleted });
    return { deleted };
  }

  async sweep(): Promise<void> {
    const n = await this.jobs.expire();
    if (n) this.config.log(`${n} job hết hạn`);
    const ids = this.secrets.olderThan(SECRET_GRACE_MS);
    if (!ids.length) return;
    const active = await this.jobs.activeAmong(ids);
    for (const id of ids) if (!active.has(id)) this.secrets.delete(id);
  }
}
