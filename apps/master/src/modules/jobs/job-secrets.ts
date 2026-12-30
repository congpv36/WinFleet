import { Injectable } from '@nestjs/common';
import type { Secrets } from './steps.js';

@Injectable()
export class JobSecrets {
  private readonly map = new Map<string, { secrets: Secrets; at: number }>();

  set(jobId: string, secrets: Secrets): void {
    if (Object.keys(secrets).length) this.map.set(jobId, { secrets, at: Date.now() });
  }

  get(jobId: string): Secrets | null {
    return this.map.get(jobId)?.secrets ?? null;
  }

  delete(jobId: string): void {
    this.map.delete(jobId);
  }

  olderThan(ms: number): string[] {
    const limit = Date.now() - ms;
    return [...this.map].filter(([, v]) => v.at <= limit).map(([id]) => id);
  }
}
