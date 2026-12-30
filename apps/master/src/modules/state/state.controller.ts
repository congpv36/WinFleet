import { Controller, Get } from '@nestjs/common';
import { RequirePermission } from '../../common/auth.js';
import { TASK_CATALOG } from '@opshub/shared';
import { MasterConfig } from '../../config/master-config.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AgentStatusService } from '../jobs/agent-status.service.js';
import { JobsRepository } from '../jobs/jobs.repository.js';
import { jobView } from '../jobs/jobs.service.js';
import { ReleasesService } from '../releases/releases.service.js';
import { masterClock } from '../schedules/schedule-rule.js';
import { SchedulesService } from '../schedules/schedules.service.js';
import { WorkflowsService } from '../workflows/workflows.service.js';

const RECENT_JOBS = 100;
const tasks = Object.fromEntries(
  Object.entries(TASK_CATALOG).map(([k, v]) => [k, { title: v.title, readOnly: v.readOnly, secretParams: v.secretParams ?? [] }]),
);

@Controller('api/state')
@RequirePermission('fleet.view')
export class StateController {
  constructor(
    private readonly agents: AgentsRepository,
    private readonly status: AgentStatusService,
    private readonly jobs: JobsRepository,
    private readonly workflows: WorkflowsService,
    private readonly schedules: SchedulesService,
    private readonly releases: ReleasesService,
    private readonly config: MasterConfig,
  ) {}

  @Get()
  async state() {
    const [agents, active, jobs, workflows, releases] = await Promise.all([
      this.agents.list(),
      this.jobs.activeCounts(),
      this.jobs.recent(RECENT_JOBS),
      this.workflows.list(),
      this.releases.list(),
    ]);
    return {
      serverTime: Date.now(),
      clock: masterClock(),
      agents: agents.map((a) => this.status.view(a, active)),
      jobs: jobs.map(jobView),
      workflows,
      schedules: await this.schedules.viewAll(agents, active),
      releases,
      releaseKeep: this.config.releaseKeep,
      tasks,
    };
  }
}
