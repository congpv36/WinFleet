import type { Params } from '@opshub/shared';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';
import { Agent } from '../agents/agent.entity.js';
import { Batch } from './batch.entity.js';

export const ACTIVE_STATUSES = ['queued', 'sent', 'running'];
export const DONE_STATUSES = ['ok', 'fail', 'needs_human'];

@Entity('jobs')
@Index('jobs_agent_status', ['agentId', 'status'])
@Index('jobs_batch', ['batchId'])
@Index('jobs_seq', ['seq'], { unique: true })
export class Job {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'jobs_pkey' })
  id!: string;

  @Column({ type: 'bigint', generated: 'identity', generatedIdentity: 'ALWAYS', insert: false, update: false })
  seq!: string;

  @Column('uuid', { name: 'agent_id' })
  agentId!: string;

  @ManyToOne(() => Agent)
  @JoinColumn({ name: 'agent_id', foreignKeyConstraintName: 'jobs_agent_fkey' })
  agent?: Agent;

  @Column('uuid', { name: 'batch_id', nullable: true })
  batchId!: string | null;

  @ManyToOne(() => Batch, { nullable: true })
  @JoinColumn({ name: 'batch_id', foreignKeyConstraintName: 'jobs_batch_fkey' })
  batch?: Batch | null;

  @TextColumn()
  type!: string;

  @JsonColumn()
  params!: Params;

  @TextColumn()
  status!: string;

  @JsonColumn({ nullable: true })
  result!: unknown;

  @TextColumn({ nullable: true })
  error!: string | null;

  @TextColumn({ name: 'created_by' })
  createdBy!: string;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'expires_at' })
  expiresAt!: number;

  @TimeColumn({ name: 'sent_at', nullable: true })
  sentAt!: number | null;

  @TimeColumn({ name: 'started_at', nullable: true })
  startedAt!: number | null;

  @TimeColumn({ name: 'finished_at', nullable: true })
  finishedAt!: number | null;
}
