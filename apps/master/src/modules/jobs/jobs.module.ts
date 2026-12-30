import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { KeysModule } from '../keys/keys.module.js';
import { AgentStatusService } from './agent-status.service.js';
import { JobSecrets } from './job-secrets.js';
import { JobsController } from './jobs.controller.js';
import { JobsRepository } from './jobs.repository.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [AgentsModule, KeysModule],
  controllers: [JobsController],
  providers: [JobsRepository, JobsService, JobSecrets, AgentStatusService],
  exports: [JobsRepository, JobsService, AgentStatusService],
})
export class JobsModule {}
