import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, LessThanOrEqual, MoreThan } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { isUuid } from '../../common/text.js';
import { Schedule } from './schedule.entity.js';

@Injectable()
export class SchedulesRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async find(id: string): Promise<Schedule | null> {
    return isUuid(id) ? this.ds.manager.findOneBy(Schedule, { id }) : null;
  }

  lock(id: string, em: EntityManager): Promise<Schedule | null> {
    return em.findOne(Schedule, { where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  list(): Promise<Schedule[]> {
    return this.ds.manager.find(Schedule, { order: { nextRunAt: { direction: 'ASC', nulls: 'LAST' }, createdAt: 'DESC' } });
  }

  count(): Promise<number> {
    return this.ds.manager.count(Schedule);
  }

  due(now: number): Promise<Schedule[]> {
    return this.ds.manager.find(Schedule, { where: { enabled: true, nextRunAt: LessThanOrEqual(now) }, order: { nextRunAt: 'ASC', createdAt: 'ASC' } });
  }

  upcoming(now: number): Promise<Schedule[]> {
    return this.ds.manager.findBy(Schedule, { enabled: true, nextRunAt: MoreThan(now) });
  }

  enabledOf(agentId: string): Promise<Schedule[]> {
    return this.ds.manager.findBy(Schedule, { agentId, enabled: true });
  }

  async insert(row: QueryDeepPartialEntity<Schedule>): Promise<void> {
    await this.ds.manager.insert(Schedule, row);
  }

  async update(id: string, set: QueryDeepPartialEntity<Schedule>, em: EntityManager = this.ds.manager): Promise<void> {
    await em.update(Schedule, { id }, set);
  }

  async updateIfEnabled(row: Schedule, set: QueryDeepPartialEntity<Schedule>): Promise<boolean> {
    const r = await this.ds.manager.update(Schedule, { id: row.id, enabled: true }, set);
    return !!r.affected;
  }

  async updateIfDueAt(row: Schedule, set: QueryDeepPartialEntity<Schedule>): Promise<boolean> {
    const r = await this.ds.manager.update(Schedule, { id: row.id, enabled: true, nextRunAt: row.nextRunAt! }, set);
    return !!r.affected;
  }

  async delete(id: string): Promise<void> {
    await this.ds.manager.delete(Schedule, { id });
  }

  transaction<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
    return this.ds.transaction(fn);
  }
}
