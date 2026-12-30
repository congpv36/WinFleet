import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';
import type { AgentApps, AgentCrash, AgentHealth } from './agent-reports.js';

@Entity('agents')
@Index('agents_active_name', { synchronize: false })
export class Agent {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'agents_pkey' })
  id!: string;

  @TextColumn()
  name!: string;

  @TextColumn({ name: 'secret_hash' })
  secretHash!: string;

  @TextColumn({ nullable: true })
  hostname!: string | null;

  @TextColumn({ nullable: true })
  platform!: string | null;

  @TextColumn({ nullable: true })
  version!: string | null;

  @JsonColumn()
  capabilities!: string[];

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'last_seen', nullable: true })
  lastSeen!: number | null;

  @Column('boolean', { default: false })
  revoked!: boolean;

  @TextColumn({ name: 'target_version', nullable: true })
  targetVersion!: string | null;

  @TextColumn({ name: 'update_state', nullable: true })
  updateState!: string | null;

  @TextColumn({ name: 'update_error', nullable: true })
  updateError!: string | null;

  @TimeColumn({ name: 'update_at', nullable: true })
  updateAt!: number | null;

  @JsonColumn({ nullable: true })
  apps!: AgentApps | null;

  @JsonColumn({ nullable: true })
  health!: AgentHealth | null;

  @JsonColumn({ name: 'last_crash', nullable: true })
  lastCrash!: AgentCrash | null;

  @TimeColumn({ name: 'offline_alert', nullable: true })
  offlineAlert!: number | null;
}
