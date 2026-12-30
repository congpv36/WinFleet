import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermission } from '../../common/auth.js';
import { AuditService } from './audit.service.js';

@Controller('api/audit')
@RequirePermission('audit.view')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query('limit') limit?: string) {
    return this.audit.list(Math.min(Math.max(parseInt(String(limit ?? '100'), 10) || 100, 1), 500));
  }
}
