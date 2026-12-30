import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1798600000000 implements MigrationInterface {
  name = 'Init1798600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE meta (
        key text PRIMARY KEY,
        value jsonb NOT NULL
      );

      CREATE TABLE audit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        ts timestamptz(3) NOT NULL,
        actor text NOT NULL,
        action text NOT NULL,
        detail jsonb
      );
      CREATE INDEX audit_ts ON audit (ts);

      CREATE TABLE agents (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        secret_hash text NOT NULL,
        hostname text,
        platform text,
        version text,
        capabilities jsonb NOT NULL,
        created_at timestamptz(3) NOT NULL,
        last_seen timestamptz(3),
        revoked boolean NOT NULL DEFAULT false,
        target_version text,
        update_state text,
        update_error text,
        update_at timestamptz(3),
        apps jsonb,
        health jsonb,
        last_crash jsonb,
        offline_alert timestamptz(3)
      );
      CREATE UNIQUE INDEX agents_active_name ON agents (lower(name)) WHERE NOT revoked;

      CREATE TABLE enroll_tokens (
        token_hash text PRIMARY KEY,
        label text NOT NULL,
        created_at timestamptz(3) NOT NULL,
        expires_at timestamptz(3) NOT NULL,
        used_at timestamptz(3)
      );

      CREATE TABLE batches (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        workflow_id uuid,
        schedule_id uuid,
        agent_id uuid NOT NULL,
        created_at timestamptz(3) NOT NULL
      );
      CREATE INDEX batches_schedule ON batches (schedule_id);

      CREATE TABLE jobs (
        id uuid PRIMARY KEY,
        seq bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
        agent_id uuid NOT NULL CONSTRAINT jobs_agent_fkey REFERENCES agents (id),
        batch_id uuid CONSTRAINT jobs_batch_fkey REFERENCES batches (id),
        type text NOT NULL,
        params jsonb NOT NULL,
        status text NOT NULL,
        result jsonb,
        error text,
        created_by text NOT NULL,
        created_at timestamptz(3) NOT NULL,
        expires_at timestamptz(3) NOT NULL,
        sent_at timestamptz(3),
        started_at timestamptz(3),
        finished_at timestamptz(3)
      );
      CREATE UNIQUE INDEX jobs_seq ON jobs (seq);
      CREATE INDEX jobs_agent_status ON jobs (agent_id, status);
      CREATE INDEX jobs_batch ON jobs (batch_id);

      CREATE TABLE workflows (
        id uuid PRIMARY KEY,
        name text NOT NULL CONSTRAINT workflows_name_key UNIQUE,
        steps jsonb NOT NULL,
        created_at timestamptz(3) NOT NULL,
        updated_at timestamptz(3) NOT NULL
      );

      CREATE TABLE schedules (
        id uuid PRIMARY KEY,
        name text NOT NULL,
        agent_id uuid NOT NULL CONSTRAINT schedules_agent_fkey REFERENCES agents (id),
        steps jsonb NOT NULL,
        secrets text,
        rule jsonb NOT NULL,
        grace_min integer NOT NULL,
        enabled boolean NOT NULL DEFAULT true,
        pause_reason text,
        next_run_at timestamptz(3),
        last_due_at timestamptz(3),
        last_state text,
        last_reason text,
        last_batch_id uuid,
        created_at timestamptz(3) NOT NULL,
        updated_at timestamptz(3) NOT NULL
      );
      CREATE INDEX schedules_due ON schedules (enabled, next_run_at);

      CREATE TABLE releases (
        version text PRIMARY KEY,
        sha256 text NOT NULL,
        size integer NOT NULL,
        manifest jsonb NOT NULL,
        sig text NOT NULL,
        created_at timestamptz(3) NOT NULL,
        note text
      );
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE releases, schedules, workflows, jobs, batches, enroll_tokens, agents, audit, meta');
  }
}
