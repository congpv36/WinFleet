import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { Role } from '../../common/permissions.js';
import { TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('users')
@Index('users_username', ['username'], { unique: true })
export class User {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'users_pkey' })
  id!: string;

  @TextColumn()
  username!: string;

  @TextColumn()
  role!: Role;

  @TextColumn({ name: 'password_hash' })
  passwordHash!: string;

  @Column('boolean', { name: 'must_change_password' })
  mustChangePassword!: boolean;

  @Column('boolean', { default: false })
  disabled!: boolean;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'last_login_at', nullable: true })
  lastLoginAt!: number | null;
}
