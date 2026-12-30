import { Injectable } from '@nestjs/common';
import { MasterConfig } from '../../config/master-config.js';
import { AgentsService } from '../agents/agents.service.js';
import { AgentConnections } from '../agents/connections.js';
import { SessionsService } from '../auth/sessions.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { SchedulesService } from '../schedules/schedules.service.js';

@Injectable()
export class BackgroundService {
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly agents: AgentsService,
    private readonly connections: AgentConnections,
    private readonly jobs: JobsService,
    private readonly schedules: SchedulesService,
    private readonly sessions: SessionsService,
    private readonly config: MasterConfig,
  ) {}

  start(): void {
    this.every(this.config.sweepMs, 'dọn dẹp định kỳ', async () => {
      this.connections.terminateStale(this.config.heartbeatMs * 3);
      await this.jobs.sweep();
      await this.agents.alertLongOffline();
      await this.sessions.deleteExpired();
    });
    this.every(this.config.scheduleTickMs, 'kiểm lịch hẹn', () => this.schedules.tick());
  }

  async stop(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    await Promise.allSettled(this.running);
  }

  private every(ms: number, name: string, work: () => Promise<void>): void {
    let current: Promise<void> | null = null;
    let lastError = '';
    const timer = setInterval(() => {
      if (current) return;
      const p = work()
        .then(() => {
          lastError = '';
        })
        .catch((e) => {
          const text = String((e as Error)?.message ?? e);
          if (text !== lastError) this.config.log(`Lỗi khi ${name}: ${text}`);
          lastError = text;
        })
        .finally(() => {
          this.running.delete(p);
          current = null;
        });
      current = p;
      this.running.add(p);
    }, ms);
    timer.unref();
    this.timers.push(timer);
  }
}
