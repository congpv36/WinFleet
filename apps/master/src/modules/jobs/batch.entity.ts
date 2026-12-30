import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('batches')
@Index('batches_schedule', ['scheduleId'])
export class Batch {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'batches_pkey' })
  id!: string;

  @TextColumn()
  name!: string;

  @Column('uuid', { name: 'workflow_id', nullable: true })
  workflowId!: string | null;

  @Column('uuid', { name: 'schedule_id', nullable: true })
  scheduleId!: string | null;

  @Column('uuid', { name: 'agent_id' })
  agentId!: string;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;
}
