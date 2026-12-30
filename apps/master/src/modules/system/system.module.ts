import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { BackgroundService } from './background.service.js';
import { SystemController } from './system.controller.js';

@Module({ imports: [AuthModule, AgentsModule, JobsModule, SchedulesModule], controllers: [SystemController], providers: [BackgroundService], exports: [BackgroundService] })
export class SystemModule {}
