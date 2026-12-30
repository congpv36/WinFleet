import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity.js';
import { Release } from './release.entity.js';

@Injectable()
export class ReleasesRepository {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  find(version: string): Promise<Release | null> {
    return this.ds.manager.findOneBy(Release, { version });
  }

  list(): Promise<Release[]> {
    return this.ds.manager.find(Release, { order: { createdAt: 'DESC' } });
  }

  async insert(row: QueryDeepPartialEntity<Release>): Promise<void> {
    await this.ds.manager.insert(Release, row);
  }

  async setNote(version: string, note: string | null): Promise<void> {
    await this.ds.manager.update(Release, { version }, { note });
  }

  async delete(version: string): Promise<void> {
    await this.ds.manager.delete(Release, { version });
  }

  async usedVersions(): Promise<Set<string>> {
    const rows: { v: string }[] = await this.ds.query(
      `SELECT version AS v FROM agents WHERE NOT revoked AND version IS NOT NULL
       UNION
       SELECT target_version FROM agents WHERE NOT revoked AND target_version IS NOT NULL AND COALESCE(update_state, '') <> 'done'`,
    );
    return new Set(rows.map((r) => r.v));
  }

  async isTarget(version: string): Promise<boolean> {
    const rows = await this.ds.query(
      `SELECT 1 FROM agents WHERE target_version = $1 AND NOT revoked AND COALESCE(update_state, '') NOT IN ('done', 'failed') LIMIT 1`,
      [version],
    );
    return rows.length > 0;
  }
}
