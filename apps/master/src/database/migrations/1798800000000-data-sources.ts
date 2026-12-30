import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DataSources1798800000000 implements MigrationInterface {
  name = 'DataSources1798800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE data_sources (
        id uuid PRIMARY KEY,
        spreadsheet_id text NOT NULL,
        sheet_id integer NOT NULL,
        title text NOT NULL,
        sheet_title text NOT NULL,
        rows jsonb NOT NULL,
        row_count integer NOT NULL,
        synced_at timestamptz(3) NOT NULL,
        last_error text,
        last_error_at timestamptz(3),
        created_by text NOT NULL,
        created_at timestamptz(3) NOT NULL,
        CONSTRAINT data_sources_sheet_key UNIQUE (spreadsheet_id, sheet_id)
      );
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE data_sources');
  }
}
