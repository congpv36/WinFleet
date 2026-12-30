import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MasterConfig } from '../config/master-config.js';
import { dataSourceOptions } from './data-source-options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [MasterConfig],
      useFactory: (config: MasterConfig) => ({ ...dataSourceOptions(config.databaseUrl), retryAttempts: 1, retryDelay: 0 }),
    }),
  ],
})
export class DatabaseModule {}
