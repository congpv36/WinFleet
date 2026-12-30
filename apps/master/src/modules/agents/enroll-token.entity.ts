import { Entity, PrimaryColumn } from 'typeorm';
import { TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('enroll_tokens')
export class EnrollToken {
  @PrimaryColumn('text', { name: 'token_hash', primaryKeyConstraintName: 'enroll_tokens_pkey' })
  tokenHash!: string;

  @TextColumn()
  label!: string;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'expires_at' })
  expiresAt!: number;

  @TimeColumn({ name: 'used_at', nullable: true })
  usedAt!: number | null;
}
