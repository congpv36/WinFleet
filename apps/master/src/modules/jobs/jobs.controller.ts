import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Actor, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { JobsService } from './jobs.service.js';

@Controller('api/jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Post()
  @RequirePermission('jobs.dispatch')
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.jobs.create(body, actor);
  }

  @Post('clear')
  @RequirePermission('jobs.clear')
  @HttpCode(200)
  clear(@Actor() actor: string) {
    return this.jobs.clearFinished(actor);
  }

  @Get(':id')
  @RequirePermission('fleet.view')
  get(@Param('id') id: string) {
    return this.jobs.get(id);
  }
}
