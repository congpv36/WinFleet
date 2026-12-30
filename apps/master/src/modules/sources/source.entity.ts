import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';
import { JsonColumn, TextColumn, TimeColumn } from '../../database/columns.js';

@Entity('data_sources')
@Unique('data_sources_sheet_key', ['spreadsheetId', 'sheetId'])
export class DataSourceSheet {
  @PrimaryColumn('uuid', { primaryKeyConstraintName: 'data_sources_pkey' })
  id!: string;

  @TextColumn({ name: 'spreadsheet_id' })
  spreadsheetId!: string;

  @Column('integer', { name: 'sheet_id' })
  sheetId!: number;

  @TextColumn()
  title!: string;

  @TextColumn({ name: 'sheet_title' })
  sheetTitle!: string;

  @JsonColumn({ select: false })
  rows!: string[][];

  @Column('integer', { name: 'row_count' })
  rowCount!: number;

  @TimeColumn({ name: 'synced_at' })
  syncedAt!: number;

  @TextColumn({ name: 'last_error', nullable: true })
  lastError!: string | null;

  @TimeColumn({ name: 'last_error_at', nullable: true })
  lastErrorAt!: number | null;

  @TextColumn({ name: 'created_by' })
  createdBy!: string;

  @TimeColumn({ name: 'created_at' })
  createdAt!: number;
}
