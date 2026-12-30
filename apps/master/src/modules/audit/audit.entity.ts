import { Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('audit')
@Index('audit_ts', ['ts'])
export class AuditEntry {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'ALWAYS', primaryKeyConstraintName: 'audit_pkey' })
  id!: string;

  @TimeColumn()
  ts!: number;

  @TextColumn()
  actor!: string;

  @TextColumn()
  action!: string;

  @JsonColumn({ nullable: true })
  detail!: unknown;
}
