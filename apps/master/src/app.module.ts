import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DomainEventsModule } from './common/domain-events.js';
import { ErrorFilter } from './common/error.filter.js';
import { ConfigModule } from './config/config.module.js';
import type { MasterConfig } from './config/master-config.js';
import { DatabaseModule } from './database/database.module.js';
import { AgentsModule } from './modules/agents/agents.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { GatewayModule } from './modules/gateway/gateway.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { ReleasesModule } from './modules/releases/releases.module.js';
import { SchedulesModule } from './modules/schedules/schedules.module.js';
import { SourcesModule } from './modules/sources/sources.module.js';
import { StateModule } from './modules/state/state.module.js';
import { SystemModule } from './modules/system/system.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { WorkflowsModule } from './modules/workflows/workflows.module.js';

@Module({})
export class AppModule {
  static register(config: MasterConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(config),
        DatabaseModule,
        DomainEventsModule,
        AuditModule,
        UsersModule,
        AuthModule,
        AgentsModule,
        JobsModule,
        WorkflowsModule,
        SchedulesModule,
        ReleasesModule,
        SourcesModule,
        GatewayModule,
        StateModule,
        SystemModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
    };
  }
}
