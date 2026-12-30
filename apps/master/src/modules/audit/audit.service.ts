import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditEntry } from './audit.entity.js';

@Injectable()
export class AuditService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async write(actor: string, action: string, detail: unknown = null, em: EntityManager = this.ds.manager): Promise<void> {
    await em.insert(AuditEntry, { ts: Date.now(), actor, action, detail: detail as object });
  }

  async list(limit: number) {
    const rows = await this.ds.manager.find(AuditEntry, { order: { id: 'DESC' }, take: limit });
    return rows.map((r) => ({ id: Number(r.id), ts: r.ts, actor: r.actor, action: r.action, detail: r.detail }));
  }
}
