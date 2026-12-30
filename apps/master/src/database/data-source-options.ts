import type { DataSourceOptions } from 'typeorm';
import { Agent } from '../modules/agents/agent.entity.js';
import { EnrollToken } from '../modules/agents/enroll-token.entity.js';
import { AuditEntry } from '../modules/audit/audit.entity.js';
import { Session } from '../modules/auth/session.entity.js';
import { Batch } from '../modules/jobs/batch.entity.js';
import { Job } from '../modules/jobs/job.entity.js';
import { Meta } from '../modules/keys/meta.entity.js';
import { Release } from '../modules/releases/release.entity.js';
import { Schedule } from '../modules/schedules/schedule.entity.js';
import { DataSourceSheet } from '../modules/sources/source.entity.js';
import { User } from '../modules/users/user.entity.js';
import { Workflow } from '../modules/workflows/workflow.entity.js';
import { Init1798600000000 } from './migrations/1798600000000-init.js';
import { Users1798700000000 } from './migrations/1798700000000-users.js';
import { DataSources1798800000000 } from './migrations/1798800000000-data-sources.js';

export const dataSourceOptions = (url: string): DataSourceOptions => ({
  type: 'postgres',
  url,
  entities: [Meta, AuditEntry, Agent, EnrollToken, Batch, Job, Workflow, Schedule, Release, User, Session, DataSourceSheet],
  migrations: [Init1798600000000, Users1798700000000, DataSources1798800000000],
  migrationsRun: true,
  synchronize: false,
  extra: { max: 10, connectionTimeoutMillis: 10_000 },
});
