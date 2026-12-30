import { Body, Controller, Delete, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Actor, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { SchedulesService } from './schedules.service.js';

@Controller('api/schedules')
@RequirePermission('plans.manage')
export class SchedulesController {
  constructor(private readonly schedules: SchedulesService) {}

  @Post()
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.schedules.save(null, body, actor);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: JsonBody, @Actor() actor: string) {
    return this.schedules.save(id, body, actor);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Actor() actor: string) {
    await this.schedules.remove(id, actor);
    return { ok: true };
  }

  @Post(':id/run')
  @RequirePermission('jobs.dispatch')
  run(@Param('id') id: string, @Actor() actor: string) {
    return this.schedules.runNow(id, actor);
  }

  @Post(':id/pause')
  @HttpCode(200)
  pause(@Param('id') id: string, @Actor() actor: string) {
    return this.schedules.pause(id, actor);
  }

  @Post(':id/resume')
  @HttpCode(200)
  resume(@Param('id') id: string, @Actor() actor: string) {
    return this.schedules.resume(id, actor);
  }
}
