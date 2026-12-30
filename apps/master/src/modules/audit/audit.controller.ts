import { Controller, Get, Query } from '@nestjs/common';
import { AuditService } from './audit.service.js';

@Controller('api/audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query('limit') limit?: string) {
    return this.audit.list(Math.min(Math.max(parseInt(String(limit ?? '100'), 10) || 100, 1), 500));
  }
}
