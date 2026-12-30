import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Actor, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { SourcesService } from './sources.service.js';

@Controller('api/sources')
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  @Get()
  @RequirePermission('sources.manage')
  list() {
    return this.sources.list();
  }

  @Put('account')
  @RequirePermission('sources.manage')
  setKey(@Body() body: JsonBody, @Actor() actor: string) {
    return this.sources.setKey(body, actor);
  }

  @Get(':id')
  @RequirePermission('sources.manage')
  get(@Param('id') id: string) {
    return this.sources.get(id);
  }

  @Post('inspect')
  @HttpCode(200)
  @RequirePermission('sources.manage')
  inspect(@Body() body: JsonBody) {
    return this.sources.inspect(body);
  }

  @Post()
  @RequirePermission('sources.manage')
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.sources.create(body, actor);
  }

  @Post(':id/sync')
  @HttpCode(200)
  @RequirePermission('sources.manage')
  sync(@Param('id') id: string, @Actor() actor: string) {
    return this.sources.sync(id, actor);
  }

  @Delete(':id')
  @RequirePermission('sources.manage')
  async remove(@Param('id') id: string, @Actor() actor: string) {
    await this.sources.remove(id, actor);
    return { ok: true };
  }
}
