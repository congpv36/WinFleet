import { Module } from '@nestjs/common';
import { GoogleSheetsClient } from './google-sheets.client.js';
import { SourcesController } from './sources.controller.js';
import { SourcesService } from './sources.service.js';

@Module({ controllers: [SourcesController], providers: [SourcesService, GoogleSheetsClient], exports: [SourcesService] })
export class SourcesModule {}
