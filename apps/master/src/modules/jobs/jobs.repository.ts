import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, MoreThan } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { isUuid } from '../../common/text.js';
import { Batch } from './batch.entity.js';
import { ACTIVE_STATUSES, DONE_STATUSES, Job } from './job.entity.js';

@Injectable()
export class JobsRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async find(id: unknown): Promise<Job | null> {
    return isUuid(id) ? this.ds.manager.findOne(Job, { where: { id }, relations: { batch: true } }) : null;
  }

  async findMany(ids: string[]): Promise<Job[]> {
    return this.ds.manager.find(Job, { where: { id: In(ids) }, relations: { batch: true }, order: { seq: 'ASC' } });
  }

  recent(limit: number): Promise<Job[]> {
    return this.ds.manager.find(Job, { relations: { batch: true }, order: { seq: 'DESC' }, take: limit });
  }

  pending(agentId: string): Promise<Job[]> {
    return this.ds.manager.find(Job, {
      where: { agentId, status: In(ACTIVE_STATUSES), expiresAt: MoreThan(Date.now()) },
      order: { seq: 'ASC' },
    });
  }

  async activeCounts(em: EntityManager = this.ds.manager): Promise<Map<string, number>> {
    const rows = await em
      .createQueryBuilder(Job, 'j')
      .select('j.agent_id', 'agentId')
      .addSelect('COUNT(*)::int', 'n')
      .where('j.status IN (:...active) AND j.expires_at > :now', { active: ACTIVE_STATUSES, now: new Date() })
      .groupBy('j.agent_id')
      .getRawMany<{ agentId: string; n: number }>();
    return new Map(rows.map((r) => [r.agentId, r.n]));
  }

  async batchStatuses(batchIds: string[]): Promise<Map<string, Record<string, number>>> {
    const out = new Map<string, Record<string, number>>();
    if (!batchIds.length) return out;
    const rows = await this.ds.manager
      .createQueryBuilder(Job, 'j')
      .select('j.batch_id', 'batchId')
      .addSelect('j.status', 'status')
      .addSelect('COUNT(*)::int', 'n')
      .where('j.batch_id IN (:...batchIds)', { batchIds })
      .groupBy('j.batch_id')
      .addGroupBy('j.status')
      .getRawMany<{ batchId: string; status: string; n: number }>();
    for (const r of rows) out.set(r.batchId, { ...out.get(r.batchId), [r.status]: r.n });
    return out;
  }

  async insert(job: QueryDeepPartialEntity<Job>, em: EntityManager = this.ds.manager): Promise<void> {
    await em.insert(Job, job);
  }

  async insertBatch(batch: QueryDeepPartialEntity<Batch>, em: EntityManager): Promise<void> {
    await em.insert(Batch, batch);
  }

  async markSent(id: string): Promise<void> {
    await this.ds.manager.update(Job, { id, status: 'queued' }, { status: 'sent', sentAt: Date.now() });
  }

  async markRunning(id: string, agentId: string): Promise<void> {
    await this.ds.manager.update(Job, { id, agentId, status: In(['queued', 'sent']) }, { status: 'running', startedAt: Date.now() });
  }

  async finish(id: string, agentId: string, r: { status: string; result: unknown; error: string | null; startedAt: number }): Promise<Job | null> {
    const res = await this.ds.manager
      .createQueryBuilder()
      .update(Job)
      .set({
        status: r.status,
        result: r.result as object,
        error: r.error,
        finishedAt: Date.now(),
        startedAt: () => 'COALESCE(started_at, :startedAt)',
      })
      .where('id = :id AND agent_id = :agentId AND status NOT IN (:...done)', { id, agentId, done: DONE_STATUSES })
      .setParameter('startedAt', new Date(r.startedAt))
      .execute();
    return res.affected ? this.find(id) : null;
  }

  async expire(): Promise<number> {
    const now = Date.now();
    const r = await this.ds.manager
      .createQueryBuilder()
      .update(Job)
      .set({ status: 'expired', finishedAt: now })
      .where('status IN (:...active) AND expires_at <= :now', { active: ACTIVE_STATUSES, now: new Date(now) })
      .execute();
    return r.affected ?? 0;
  }

  async activeAmong(ids: string[]): Promise<Set<string>> {
    const rows = await this.ds.manager.find(Job, { select: { id: true }, where: { id: In(ids), status: In(ACTIVE_STATUSES) } });
    return new Set(rows.map((r) => r.id));
  }

  clearFinished(): Promise<number> {
    return this.ds.transaction(async (em) => {
      const r = await em.delete(Job, { status: In([...DONE_STATUSES, 'expired']) });
      await em.query('DELETE FROM batches b WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.batch_id = b.id)');
      return r.affected ?? 0;
    });
  }

  transaction<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
    return this.ds.transaction(fn);
  }
}
