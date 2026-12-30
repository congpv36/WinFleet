import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { ReleasesModule } from '../releases/releases.module.js';
import { AgentMessagesService } from './agent-messages.service.js';
import { AgentGateway } from './agent.gateway.js';

@Module({ imports: [AgentsModule, JobsModule, ReleasesModule], providers: [AgentGateway, AgentMessagesService], exports: [AgentGateway] })
export class GatewayModule {}
