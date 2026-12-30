import { Module } from '@nestjs/common';
import { KeysModule } from '../keys/keys.module.js';
import { AgentsController } from './agents.controller.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentsService } from './agents.service.js';
import { AgentConnections } from './connections.js';

@Module({
  imports: [KeysModule],
  controllers: [AgentsController],
  providers: [AgentsRepository, AgentsService, AgentConnections],
  exports: [AgentsRepository, AgentsService, AgentConnections],
})
export class AgentsModule {}
