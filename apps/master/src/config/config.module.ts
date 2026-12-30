import { type DynamicModule, Global, Module } from '@nestjs/common';
import { MasterConfig } from './master-config.js';

@Global()
@Module({})
export class ConfigModule {
  static register(config: MasterConfig): DynamicModule {
    return { module: ConfigModule, providers: [{ provide: MasterConfig, useValue: config }], exports: [MasterConfig] };
  }
}
