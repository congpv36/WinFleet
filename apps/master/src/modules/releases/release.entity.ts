import type { ReleaseManifest } from '@opshub/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('releases')
export class Release {
  @PrimaryColumn('text', { primaryKeyConstraintName: 'releases_pkey' })
  version!: string;

  @TextColumn()
  sha256!: string;

  @Column('integer')
  size!: number;

  @JsonColumn()
  manifest!: ReleaseManifest;

  @TextColumn()
  sig!: string;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TextColumn({ nullable: true })
  note!: string | null;
}
