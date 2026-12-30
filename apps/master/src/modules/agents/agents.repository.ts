import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { isUuid } from '../../common/text.js';
import { Agent } from './agent.entity.js';
import { EnrollToken } from './enroll-token.entity.js';

@Injectable()
export class AgentsRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async find(id: unknown, em: EntityManager = this.ds.manager): Promise<Agent | null> {
    return isUuid(id) ? em.findOneBy(Agent, { id }) : null;
  }

  async lock(id: string, em: EntityManager): Promise<Agent | null> {
    return em.findOne(Agent, { where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  list(): Promise<Agent[]> {
    return this.ds.manager.find(Agent, { order: { createdAt: 'ASC', id: 'ASC' } });
  }

  async nameTaken(name: string, em: EntityManager = this.ds.manager): Promise<boolean> {
    return em.createQueryBuilder(Agent, 'a').where('NOT a.revoked AND lower(a.name) = lower(:name)', { name }).getExists();
  }

  async insert(agent: QueryDeepPartialEntity<Agent>, em: EntityManager): Promise<void> {
    await em.insert(Agent, agent);
  }

  async update(id: string, set: QueryDeepPartialEntity<Agent>, em: EntityManager = this.ds.manager): Promise<void> {
    await em.update(Agent, { id }, set);
  }

  async updateIfActive(id: string, set: QueryDeepPartialEntity<Agent>): Promise<boolean> {
    const r = await this.ds.manager.update(Agent, { id, revoked: false }, set);
    return !!r.affected;
  }

  async mergeApps(id: string, apps: object): Promise<void> {
    await this.ds.query(`UPDATE agents SET apps = COALESCE(apps, '{}'::jsonb) || $1::jsonb WHERE id = $2`, [JSON.stringify(apps), id]);
  }

  async setUpdateState(id: string, version: string, state: string, error: string | null): Promise<boolean> {
    const r = await this.ds.manager
      .createQueryBuilder()
      .update(Agent)
      .set({ updateState: state, updateError: error, updateAt: Date.now() })
      .where('id = :id AND target_version = :version', { id, version })
      .andWhere("update_state <> 'done' AND NOT (update_state = 'failed' AND :state = 'failed')", { state })
      .execute();
    return !!r.affected;
  }

  offlineSince(before: number): Promise<Agent[]> {
    return this.ds.manager
      .createQueryBuilder(Agent, 'a')
      .where('NOT a.revoked AND a.offline_alert IS NULL AND a.last_seen < :before', { before: new Date(before) })
      .getMany();
  }

  async insertToken(token: QueryDeepPartialEntity<EnrollToken>): Promise<void> {
    await this.ds.manager.insert(EnrollToken, token);
  }

  lockToken(tokenHash: string, em: EntityManager): Promise<EnrollToken | null> {
    return em.findOne(EnrollToken, { where: { tokenHash }, lock: { mode: 'pessimistic_write' } });
  }

  async useToken(tokenHash: string, em: EntityManager): Promise<void> {
    await em.update(EnrollToken, { tokenHash }, { usedAt: Date.now() });
  }

  transaction<T>(fn: (em: EntityManager) => Promise<T>): Promise<T> {
    return this.ds.transaction(fn);
  }
}
