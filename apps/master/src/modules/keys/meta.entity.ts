import { Entity, PrimaryColumn } from 'typeorm';
import { JsonColumn } from '../../database/columns.js';

@Entity('meta')
export class Meta {
  @PrimaryColumn('text', { primaryKeyConstraintName: 'meta_pkey' })
  key!: string;

  @JsonColumn()
  value!: unknown;
}
