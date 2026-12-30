import { Injectable } from '@nestjs/common';
import type { WebSocket } from 'ws';

export interface AgentConnection {
  ws: WebSocket;
  lastMsg: number;
  selfUpdate: boolean;
  ready: boolean;
}

@Injectable()
export class AgentConnections {
  private readonly map = new Map<string, AgentConnection>();

  get(agentId: string): AgentConnection | null {
    const c = this.map.get(agentId);
    return c?.ready ? c : null;
  }

  isOnline(agentId: string): boolean {
    return this.get(agentId) !== null;
  }

  isCurrent(agentId: string, conn: AgentConnection): boolean {
    return this.map.get(agentId) === conn;
  }

  put(agentId: string, conn: AgentConnection, replacedCode: number): void {
    this.map.get(agentId)?.ws.close(replacedCode, 'replaced');
    this.map.set(agentId, conn);
  }

  remove(agentId: string, conn: AgentConnection): boolean {
    return this.isCurrent(agentId, conn) && this.map.delete(agentId);
  }

  close(agentId: string, code: number, reason: string): void {
    this.map.get(agentId)?.ws.close(code, reason);
  }

  send(agentId: string, message: object): boolean {
    const conn = this.get(agentId);
    if (!conn) return false;
    conn.ws.send(JSON.stringify(message));
    return true;
  }

  terminateStale(maxIdleMs: number): void {
    const now = Date.now();
    for (const c of this.map.values()) if (now - c.lastMsg > maxIdleMs) c.ws.terminate();
  }
}
