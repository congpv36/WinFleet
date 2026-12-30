import { Entity, PrimaryColumn, Unique } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';
import type { Step } from '../jobs/steps.js';

@Entity('workflows')
@Unique('workflows_name_key', ['name'])
export class Workflow {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'workflows_pkey' })
  id!: string;

  @TextColumn()
  name!: string;

  @JsonColumn()
  steps!: Step[];

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;

  @TimeColumn({ name: 'updated_at' })
  updatedAt!: number;
}
