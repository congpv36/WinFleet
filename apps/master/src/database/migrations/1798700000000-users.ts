import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Users1798700000000 implements MigrationInterface {
  name = 'Users1798700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY,
        username text NOT NULL,
        role text NOT NULL,
        password_hash text NOT NULL,
        must_change_password boolean NOT NULL,
        disabled boolean NOT NULL DEFAULT false,
        created_at timestamptz(3) NOT NULL,
        last_login_at timestamptz(3)
      );
      CREATE UNIQUE INDEX users_username ON users (username);

      CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        user_id uuid NOT NULL CONSTRAINT sessions_user_fkey REFERENCES users (id) ON DELETE CASCADE,
        created_at timestamptz(3) NOT NULL,
        last_seen_at timestamptz(3) NOT NULL,
        expires_at timestamptz(3) NOT NULL,
        ip text
      );
      CREATE INDEX sessions_user ON sessions (user_id);

      ALTER TABLE schedules ADD COLUMN created_by text;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE schedules DROP COLUMN created_by; DROP TABLE sessions, users;');
  }
}
