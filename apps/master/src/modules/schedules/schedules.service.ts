import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/app-error.js';
import type { JsonBody } from '../../common/body.js';
import { cleanText } from '../../common/text.js';
import { MasterConfig } from '../../config/master-config.js';
import type { Agent } from '../agents/agent.entity.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AgentsService } from '../agents/agents.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AgentStatusService } from '../jobs/agent-status.service.js';
import { JobsRepository } from '../jobs/jobs.repository.js';
import { JobsService } from '../jobs/jobs.service.js';
import { type Secrets, type Step, splitStep, validateSteps } from '../jobs/steps.js';
import { DEFAULT_GRACE_MIN, MAX_GRACE_MIN, nextRun, validateRule } from './schedule-rule.js';
import type { Schedule } from './schedule.entity.js';
import { SchedulesRepository } from './schedules.repository.js';
import { type SecretBox, createSecretBox } from './secret-box.js';

const MAX_SCHEDULES = 200;
const notFound = () => new AppError(404, 'schedule_not_found', 'Không tìm thấy lịch');
const pastError = () => new AppError(400, 'schedule_past', 'Thời điểm chạy đã qua, chọn thời điểm khác');
const changedError = () => new AppError(409, 'schedule_changed', 'Lịch vừa bị thay đổi, hãy tải lại trang rồi thử lại');

@Injectable()
export class SchedulesService {
  private readonly box: SecretBox;

  constructor(
    private readonly schedules: SchedulesRepository,
    private readonly agentsRepo: AgentsRepository,
    private readonly agents: AgentsService,
    private readonly status: AgentStatusService,
    private readonly jobsRepo: JobsRepository,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {
    this.box = createSecretBox(config.dataDir);
  }

  async get(id: string): Promise<Schedule> {
    const row = await this.schedules.find(id);
    if (!row) throw notFound();
    return row;
  }

  async views(rows: Schedule[], agents: Map<string, Agent>, active: Map<string, number>) {
    const statuses = await this.jobsRepo.batchStatuses(rows.flatMap((r) => r.lastBatchId ?? []));
    const now = Date.now();
    return rows.map((r) => {
      const agent = agents.get(r.agentId);
      const waiting = r.enabled && r.nextRunAt !== null && r.nextRunAt <= now;
      return {
        id: r.id,
        name: r.name,
        agentId: r.agentId,
        steps: r.steps,
        rule: r.rule,
        graceMin: r.graceMin,
        enabled: r.enabled,
        pauseReason: r.pauseReason,
        nextRunAt: r.nextRunAt,
        waitingFor: waiting && agent ? (this.status.readyError(agent, r.steps, active)?.code ?? null) : null,
        waiting,
        last: r.lastState
          ? { dueAt: r.lastDueAt, state: r.lastState, reason: r.lastReason, batchId: r.lastBatchId, jobs: statuses.get(r.lastBatchId ?? '') ?? {} }
          : null,
        createdBy: r.createdBy,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  async viewAll(agents: Agent[], active: Map<string, number>) {
    return this.views(await this.schedules.list(), new Map(agents.map((a) => [a.id, a])), active);
  }

  private async viewOne(id: string) {
    const row = await this.get(id);
    const agent = await this.agents.get(row.agentId);
    return (await this.views([row], new Map([[agent.id, agent]]), await this.jobsRepo.activeCounts()))[0];
  }

  private readSteps(input: unknown, old: Schedule | null): { steps: Step[]; secrets: Secrets[] | null } {
    let filled = input;
    if (old && Array.isArray(input) && input.some((x) => Number.isInteger(x?.secretFrom))) {
      let saved: Secrets[];
      try {
        saved = this.openSecrets(old);
      } catch {
        throw new AppError(409, 'schedule_secret_lost', 'Không đọc được mật khẩu đã lưu, hãy nhập lại mật khẩu');
      }
      filled = input.map((x) => {
        const from = Number.isInteger(x?.secretFrom) ? old.steps[x.secretFrom] : null;
        const same = from && from.type === x.type && from.params.username === String(x.params?.username ?? '').trim();
        return same ? { type: x.type, params: { ...saved[x.secretFrom], ...x.params } } : x;
      });
    }
    const split = validateSteps(filled, { withSecrets: true }).map((x) => ({ type: x.type, ...splitStep(x) }));
    const secrets = split.map((x) => x.secrets);
    return {
      steps: split.map((x) => ({ type: x.type, params: x.publicParams })),
      secrets: secrets.some((s) => Object.keys(s).length) ? secrets : null,
    };
  }

  private openSecrets(row: Schedule): Secrets[] {
    return row.secrets ? (this.box.open(row.id, row.secrets) as Secrets[]) : [];
  }

  async save(oldId: string | null, body: JsonBody, actor: string) {
    const now = Date.now();
    const old = oldId ? await this.get(oldId) : null;
    if (!old && (await this.schedules.count()) >= MAX_SCHEDULES) throw new AppError(409, 'too_many_schedules', `Tối đa ${MAX_SCHEDULES} lịch`);
    const name = cleanText(body.name, 60);
    if (!name) throw new AppError(400, 'invalid_schedule_name', 'Tên lịch cần 1-60 ký tự');
    const agent = await this.agents.requireActive(body.agentId);
    const { steps, secrets } = this.readSteps(body.steps, old);
    const missing = this.status.capabilityError(agent, steps);
    if (missing) throw missing;
    const v = validateRule(body.rule);
    if (!v.ok) throw new AppError(400, 'invalid_schedule', v.error);
    const graceMin = (body.graceMin ?? DEFAULT_GRACE_MIN) as number;
    if (!Number.isInteger(graceMin) || graceMin < 1 || graceMin > MAX_GRACE_MIN) {
      throw new AppError(400, 'invalid_grace', `Thời gian chờ phải từ 1 đến ${MAX_GRACE_MIN} phút`);
    }
    const next = nextRun(v.rule, now);
    if (next === null) throw pastError();
    const id = old?.id ?? crypto.randomUUID();
    const data = {
      name,
      agentId: agent.id,
      steps: steps as object[],
      secrets: secrets ? this.box.seal(id, secrets) : null,
      rule: v.rule,
      graceMin,
      updatedAt: now,
    };
    if (old) {
      await this.schedules.transaction(async (em) => {
        const cur = await this.schedules.lock(id, em);
        if (!cur) throw notFound();
        const paused = cur.pauseReason === 'user';
        await this.schedules.update(id, { ...data, enabled: !paused, pauseReason: paused ? 'user' : null, nextRunAt: paused ? null : next }, em);
      });
    } else await this.schedules.insert({ id, ...data, enabled: true, nextRunAt: next, createdBy: actor, createdAt: now });
    await this.audit.write(actor, old ? 'schedule.update' : 'schedule.create', { scheduleId: id, name, agentId: agent.id, steps: steps.map((x) => x.type) });
    return this.viewOne(id);
  }

  async remove(id: string, actor: string): Promise<void> {
    const row = await this.get(id);
    await this.schedules.delete(row.id);
    await this.audit.write(actor, 'schedule.delete', { scheduleId: row.id, name: row.name });
  }

  async pause(id: string, actor: string) {
    const row = await this.get(id);
    const done = await this.schedules.updateIfEnabled(row, { enabled: false, pauseReason: 'user', nextRunAt: null, updatedAt: Date.now() });
    if (!done) throw new AppError(409, 'schedule_not_active', 'Lịch không còn hoạt động');
    await this.audit.write(actor, 'schedule.pause', { scheduleId: row.id, name: row.name });
    return this.viewOne(row.id);
  }

  async resume(id: string, actor: string) {
    const row = await this.get(id);
    await this.agents.requireActive(row.agentId);
    const next = nextRun(row.rule, Date.now());
    if (next === null) throw pastError();
    if (!row.enabled) await this.schedules.update(row.id, { enabled: true, pauseReason: null, nextRunAt: next, updatedAt: Date.now() });
    await this.audit.write(actor, 'schedule.resume', { scheduleId: row.id, name: row.name });
    return this.viewOne(row.id);
  }

  async runNow(id: string, actor: string) {
    const row = await this.get(id);
    const batch = await this.run(row, actor, { dueAt: Date.now(), manual: true });
    await this.audit.write(actor, 'schedule.run', { scheduleId: row.id, name: row.name, batchId: batch.batchId });
    return batch;
  }

  private async autoPause(row: Schedule, reason: string): Promise<void> {
    if (!(await this.schedules.updateIfEnabled(row, { enabled: false, pauseReason: reason, nextRunAt: null, updatedAt: Date.now() }))) return;
    await this.audit.write('master', 'schedule.auto_pause', { scheduleId: row.id, name: row.name, agentId: row.agentId, reason });
    this.config.log(`Lịch "${row.name}" tự tạm dừng: ${reason}`);
  }

  async pauseForRevokedAgent(agentId: string): Promise<void> {
    for (const row of await this.schedules.enabledOf(agentId)) await this.autoPause(row, 'agent_revoked');
  }

  private async run(row: Schedule, actor: string, { dueAt, manual }: { dueAt: number; manual: boolean }) {
    const agent = await this.agents.requireActive(row.agentId);
    const blocked = this.status.readyError(agent, row.steps, await this.jobsRepo.activeCounts());
    if (blocked) throw blocked;
    let secrets: Secrets[];
    try {
      secrets = this.openSecrets(row);
    } catch {
      await this.autoPause(row, 'secret_unreadable');
      throw new AppError(409, 'schedule_secret_lost', 'Không đọc được mật khẩu đã lưu, hãy sửa lịch và nhập lại mật khẩu');
    }
    const steps = row.steps.map((x, i) => ({ type: x.type, params: { ...x.params, ...secrets[i] } }));
    return this.jobs.createBatch({ agentId: agent.id, name: row.name, steps, actor, scheduleId: row.id }, async (em, batchId) => {
      const cur = await this.schedules.lock(row.id, em);
      if (!cur || cur.updatedAt !== row.updatedAt) throw changedError();
      const last = { lastDueAt: dueAt, lastState: 'sent', lastReason: null, lastBatchId: batchId };
      if (manual) return this.schedules.update(row.id, last, em);
      if (!cur.enabled || cur.nextRunAt !== row.nextRunAt) throw changedError();
      const next = nextRun(row.rule, Date.now());
      await this.schedules.update(row.id, { ...last, enabled: next !== null, nextRunAt: next }, em);
    });
  }

  private async markMissed(row: Schedule, next: number | null, reason: string): Promise<void> {
    const done = await this.schedules.updateIfDueAt(row, {
      enabled: next !== null,
      nextRunAt: next,
      lastDueAt: row.nextRunAt,
      lastState: 'missed',
      lastReason: reason,
      lastBatchId: null,
    });
    if (!done) return;
    await this.audit.write('master', 'schedule.missed', { scheduleId: row.id, name: row.name, agentId: row.agentId, at: row.nextRunAt, reason });
    this.config.log(`Lịch "${row.name}" bị lỡ (${reason})`);
  }

  private async handleDue(row: Schedule, now: number): Promise<void> {
    const agent = (await this.agentsRepo.find(row.agentId))!;
    if (agent.revoked) return this.autoPause(row, 'agent_revoked');
    const dueAt = row.nextRunAt!;
    const graceMs = row.graceMin * 60_000;
    const blocked = this.status.readyError(agent, row.steps, await this.jobsRepo.activeCounts());
    if (now - dueAt > graceMs) {
      const next = nextRun(row.rule, Math.max(dueAt, now - graceMs - 1));
      return this.markMissed(row, next, this.config.startedAt > dueAt + graceMs ? 'master_off' : (blocked?.code ?? 'master_off'));
    }
    if (blocked) return;
    await this.run(row, 'schedule', { dueAt, manual: false });
    this.config.log(`Lịch "${row.name}" đã giao việc cho ${agent.name}`);
  }

  async realign(): Promise<void> {
    const now = Date.now();
    for (const row of await this.schedules.upcoming(now)) {
      const next = nextRun(row.rule, now);
      if (next === row.nextRunAt) continue;
      if (next === null) await this.markMissed(row, null, 'clock_changed');
      else await this.schedules.updateIfDueAt(row, { nextRunAt: next });
      this.config.log(`Lịch "${row.name}" tính lại theo giờ máy Master`);
    }
  }

  async tick(): Promise<void> {
    const now = Date.now();
    for (const row of await this.schedules.due(now)) {
      try {
        await this.handleDue(row, now);
      } catch (e) {
        if (!(e instanceof AppError && e.status === 409)) this.config.log(`Lịch "${row.name}" lỗi: ${(e as Error)?.message ?? e}`);
      }
    }
  }
}
