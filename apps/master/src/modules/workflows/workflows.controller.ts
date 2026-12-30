import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { Actor, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { WorkflowsService } from './workflows.service.js';

@Controller('api')
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService) {}

  @Get('workflows')
  @RequirePermission('fleet.view')
  list() {
    return this.workflows.list();
  }

  @Post('workflows')
  @RequirePermission('plans.manage')
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.workflows.save(null, body, actor);
  }

  @Put('workflows/:id')
  @RequirePermission('plans.manage')
  update(@Param('id') id: string, @Body() body: JsonBody, @Actor() actor: string) {
    return this.workflows.save(id, body, actor);
  }

  @Delete('workflows/:id')
  @RequirePermission('plans.manage')
  async remove(@Param('id') id: string, @Actor() actor: string) {
    await this.workflows.remove(id, actor);
    return { ok: true };
  }

  @Post('batches')
  @RequirePermission('jobs.dispatch')
  dispatch(@Body() body: JsonBody, @Actor() actor: string) {
    return this.workflows.dispatch(body, actor);
  }
}
