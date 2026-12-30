import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { ReleasesModule } from '../releases/releases.module.js';
import { SchedulesModule } from '../schedules/schedules.module.js';
import { WorkflowsModule } from '../workflows/workflows.module.js';
import { StateController } from './state.controller.js';

@Module({ imports: [AgentsModule, JobsModule, WorkflowsModule, SchedulesModule, ReleasesModule], controllers: [StateController] })
export class StateModule {}
