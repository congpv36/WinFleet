import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { TextColumn, TimeColumn } from '../../database/columns.js';
import { User } from '../users/user.entity.js';

@Entity('sessions')
@Index('sessions_user', ['userId'])
export class Session {
  @PrimaryColumn('text', { name: 'token_hash', primaryKeyConstraintName: 'sessions_pkey' })
  tokenHash!: string;

  @Column('uuid', { name: 'user_id' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'sessions_user_fkey' })
  user?: User;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'last_seen_at' })
  lastSeenAt!: number;

  @TimeColumn({ name: 'expires_at' })
  expiresAt!: number;

  @TextColumn({ nullable: true })
  ip!: string | null;
}
