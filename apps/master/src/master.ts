import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { apiMiddleware } from './common/body.js';
import { MasterConfig, type MasterOptions } from './config/master-config.js';
import { MasterLock } from './database/master-lock.js';
import { AgentGateway } from './modules/gateway/agent.gateway.js';
import { SchedulesService } from './modules/schedules/schedules.service.js';
import { BackgroundService } from './modules/system/background.service.js';
import { UsersService } from './modules/users/users.service.js';
import { staticWeb } from './modules/system/static-web.js';

export interface Master {
  readonly port: number;
  needsSetup(): Promise<boolean>;
  stop(): Promise<void>;
}

export async function startMaster(options: MasterOptions, onFatal: () => void = () => process.exit(1)): Promise<Master> {
  const config = new MasterConfig(options);
  const { log } = config;
  const lock = new MasterLock(config.databaseUrl, log, () => {
    log('Mất quyền điều phối trên cơ sở dữ liệu, dừng Master');
    onFatal();
  });
  await lock.acquire();
  let app: NestExpressApplication | null = null;
  try {
    app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), { logger: false, bodyParser: false, abortOnError: false });
    app.disable('x-powered-by');
    app.set('etag', false);
    if (config.trustProxy) app.set('trust proxy', 'loopback');
    app.use(staticWeb(config.webDir, log));
    app.use(apiMiddleware(log));
    await app.init();
    await app.get(SchedulesService).realign();

    const server = app.getHttpServer() as Server;
    const gateway = app.get(AgentGateway);
    const background = app.get(BackgroundService);
    gateway.attach(server);
    await app.listen(config.port, config.host);
    background.start();
    const { port } = server.address() as AddressInfo;
    log(`Master chạy tại http://${config.host}:${port}`);

    const running = app;
    return {
      port,
      needsSetup: () => running.get(UsersService).isEmpty(),
      async stop() {
        await background.stop();
        await gateway.close();
        server.closeAllConnections();
        await running.close();
        await lock.release();
      },
    };
  } catch (e) {
    await app?.close().catch(() => {});
    await lock.release();
    throw e;
  }
}
