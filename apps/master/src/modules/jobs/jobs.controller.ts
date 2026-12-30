import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { Actor } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { JobsService } from './jobs.service.js';

@Controller('api/jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Post()
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.jobs.create(body, actor);
  }

  @Post('clear')
  @HttpCode(200)
  clear(@Actor() actor: string) {
    return this.jobs.clearFinished(actor);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.jobs.get(id);
  }
}
