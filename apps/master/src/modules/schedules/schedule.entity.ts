import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';
import { Agent } from '../agents/agent.entity.js';
import type { Step } from '../jobs/steps.js';
import type { Rule } from './schedule-rule.js';

@Entity('schedules')
@Index('schedules_due', ['enabled', 'nextRunAt'])
export class Schedule {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'schedules_pkey' })
  id!: string;

  @TextColumn()
  name!: string;

  @Column('uuid', { name: 'agent_id' })
  agentId!: string;

  @ManyToOne(() => Agent)
  @JoinColumn({ name: 'agent_id', foreignKeyConstraintName: 'schedules_agent_fkey' })
  agent?: Agent;

  @JsonColumn()
  steps!: Step[];

  @TextColumn({ nullable: true })
  secrets!: string | null;

  @JsonColumn()
  rule!: Rule;

  @Column('integer', { name: 'grace_min' })
  graceMin!: number;

  @Column('boolean', { default: true })
  enabled!: boolean;

  @TextColumn({ name: 'pause_reason', nullable: true })
  pauseReason!: string | null;

  @TimeColumn({ name: 'next_run_at', nullable: true })
  nextRunAt!: number | null;

  @TimeColumn({ name: 'last_due_at', nullable: true })
  lastDueAt!: number | null;

  @TextColumn({ name: 'last_state', nullable: true })
  lastState!: string | null;

  @TextColumn({ name: 'last_reason', nullable: true })
  lastReason!: string | null;

  @Column('uuid', { name: 'last_batch_id', nullable: true })
  lastBatchId!: string | null;

  @TextColumn({ name: 'created_by', nullable: true })
  createdBy!: string | null;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'updated_at' })
  updatedAt!: number;
}
