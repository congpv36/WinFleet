import { Module, type OnModuleInit } from '@nestjs/common';
import { DomainEvents } from '../../common/domain-events.js';
import { AgentsModule } from '../agents/agents.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SchedulesController } from './schedules.controller.js';
import { SchedulesRepository } from './schedules.repository.js';
import { SchedulesService } from './schedules.service.js';

@Module({
  imports: [AgentsModule, JobsModule],
  controllers: [SchedulesController],
  providers: [SchedulesRepository, SchedulesService],
  exports: [SchedulesService],
})
export class SchedulesModule implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly schedules: SchedulesService,
  ) {}

  onModuleInit(): void {
    this.events.on('agent.revoked', ({ agentId }) => this.schedules.pauseForRevokedAgent(agentId));
  }
}
