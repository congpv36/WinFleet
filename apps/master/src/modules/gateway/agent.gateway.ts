import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable } from '@nestjs/common';
import { CLOSE, PROTOCOL_VERSION, safeEqualHex, sha256 } from '@opshub/shared';
import { WebSocket, WebSocketServer } from 'ws';
import { cleanText } from '../../common/text.js';
import { MasterConfig } from '../../config/master-config.js';
import { cleanApps } from '../agents/agent-reports.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import { cleanCapabilities } from '../agents/agents.service.js';
import { type AgentConnection, AgentConnections } from '../agents/connections.js';
import { AuditService } from '../audit/audit.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { ReleasesService } from '../releases/releases.service.js';
import { type AgentMessage, AgentMessagesService } from './agent-messages.service.js';

const HELLO_TIMEOUT_MS = 10_000;
const MAX_QUEUED = 1000;
const INTERNAL_ERROR = 1011;

interface Session {
  agentId: string;
  conn: AgentConnection;
}

@Injectable()
export class AgentGateway {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  private readonly queues = new Set<Promise<void>>();

  constructor(
    private readonly agents: AgentsRepository,
    private readonly connections: AgentConnections,
    private readonly messages: AgentMessagesService,
    private readonly jobs: JobsService,
    private readonly releases: ReleasesService,
    private readonly audit: AuditService,
    private readonly config: MasterConfig,
  ) {
    this.wss.on('connection', (ws) => this.accept(ws));
  }

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/agent') return socket.destroy();
      this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req));
    });
  }

  async close(): Promise<void> {
    for (const ws of this.wss.clients) ws.terminate();
    await new Promise<void>((r) => this.wss.close(() => r()));
    await Promise.allSettled(this.queues);
  }

  private accept(ws: WebSocket): void {
    let session: Session | null = null;
    let queued = 0;
    let tail: Promise<void> = Promise.resolve();
    const helloTimer = setTimeout(() => ws.close(CLOSE.HELLO_TIMEOUT, 'hello timeout'), HELLO_TIMEOUT_MS);

    const enqueue = (work: () => Promise<void>) => {
      queued++;
      const p = tail
        .then(work)
        .catch((e) => {
          this.config.log('Lỗi khi xử lý tin của agent:', e);
          ws.close(INTERNAL_ERROR, 'internal error');
        })
        .finally(() => {
          queued--;
          this.queues.delete(p);
        });
      tail = p;
      this.queues.add(p);
    };

    ws.on('message', (raw) => {
      if (session) session.conn.lastMsg = Date.now();
      if (queued >= MAX_QUEUED) return ws.terminate();
      const msg = parse(raw.toString());
      if (!msg) return ws.close(CLOSE.BAD_JSON, 'bad json');
      enqueue(async () => {
        if (ws.readyState !== WebSocket.OPEN && !session) return;
        if (session) return this.messages.handle(session.agentId, msg, (m) => ws.send(JSON.stringify(m)));
        await this.hello(ws, msg, (s) => {
          clearTimeout(helloTimer);
          session = s;
        });
      });
    });
    ws.on('close', () => {
      clearTimeout(helloTimer);
      const s = session;
      if (s && this.connections.remove(s.agentId, s.conn)) {
        enqueue(() => this.audit.write(`agent:${s.agentId}`, 'agent.disconnect'));
      }
    });
    ws.on('error', () => {});
  }

  private async hello(ws: WebSocket, msg: AgentMessage, open: (s: Session) => void): Promise<void> {
    if (msg.t !== 'hello') return ws.close(CLOSE.HELLO_REQUIRED, 'hello required');
    const agent = await this.agents.find(msg.agentId);
    if (!agent || typeof msg.secret !== 'string' || !safeEqualHex(sha256(msg.secret), agent.secretHash)) {
      this.config.log('Agent xác thực sai:', cleanText(msg.agentId, 40));
      return ws.close(CLOSE.AUTH_FAILED, 'auth failed');
    }
    if (agent.revoked) return ws.close(CLOSE.REVOKED, 'revoked');
    if (ws.readyState !== WebSocket.OPEN) return;

    const conn: AgentConnection = { ws, lastMsg: Date.now(), selfUpdate: msg.selfUpdate === true, ready: false };
    this.connections.put(agent.id, conn, CLOSE.REPLACED);
    open({ agentId: agent.id, conn });

    const version = cleanText(msg.version, 32);
    const active = await this.agents.updateIfActive(agent.id, {
      lastSeen: Date.now(),
      hostname: cleanText(msg.hostname, 128),
      platform: cleanText(msg.platform, 32),
      version,
      capabilities: cleanCapabilities(msg.capabilities),
      offlineAlert: null,
    });
    if (!active) return ws.close(CLOSE.REVOKED, 'revoked');
    const apps = cleanApps(msg.apps);
    if (apps) await this.agents.mergeApps(agent.id, apps);
    await this.audit.write(`agent:${agent.id}`, 'agent.connect', { version });
    if (!this.connections.isCurrent(agent.id, conn)) return;

    ws.send(JSON.stringify({ t: 'welcome', v: PROTOCOL_VERSION, serverTime: Date.now(), heartbeatMs: this.config.heartbeatMs, name: agent.name }));
    conn.ready = true;
    await this.jobs.dispatchPending(agent.id);
    await this.releases.onAgentConnected(agent.id);
  }
}

function parse(raw: string): AgentMessage | null {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as AgentMessage) : null;
  } catch {
    return null;
  }
}
