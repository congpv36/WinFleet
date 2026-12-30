import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Actor, Public, RequirePermission } from '../../common/auth.js';
import { type JsonBody, readRaw } from '../../common/body.js';
import { ReleasesService } from './releases.service.js';
import { MAX_RELEASE } from './update-file.js';

@Controller('api')
@RequirePermission('releases.manage')
export class ReleasesController {
  constructor(private readonly releases: ReleasesService) {}

  @Get('releases')
  @RequirePermission('fleet.view')
  list() {
    return this.releases.list();
  }

  @Post('releases')
  async upload(@Req() req: Request, @Actor() actor: string, @Query('note') note?: string) {
    return this.releases.upload(await readRaw(req, MAX_RELEASE), note, actor);
  }

  @Put('releases/:version/note')
  setNote(@Param('version') version: string, @Body() body: JsonBody, @Actor() actor: string) {
    return this.releases.setNote(version, body.note, actor);
  }

  @Post('releases/:version/rollout')
  @HttpCode(200)
  rollout(@Param('version') version: string, @Body() body: JsonBody, @Actor() actor: string) {
    return this.releases.rollout(version, body, actor);
  }

  @Delete('releases/:version')
  async remove(@Param('version') version: string, @Actor() actor: string) {
    await this.releases.remove(version, actor);
    return { ok: true };
  }

  @Post('agents/:id/update/cancel')
  @HttpCode(200)
  cancel(@Param('id') id: string, @Actor() actor: string) {
    return this.releases.cancel(id, actor);
  }

  @Post('agents/:id/update/retry')
  @HttpCode(200)
  retry(@Param('id') id: string, @Actor() actor: string) {
    return this.releases.retry(id, actor);
  }

  @Public()
  @Get('agent/releases/:version')
  async download(
    @Param('version') version: string,
    @Headers('x-agent-id') agentId: string | undefined,
    @Headers('x-agent-secret') secret: string | undefined,
    @Res() res: Response,
  ) {
    const f = await this.releases.download(agentId, secret, version);
    res.writeHead(200, { 'content-type': 'application/zip', 'content-length': f.size });
    await pipeline(fs.createReadStream(f.path), res).catch(() => res.destroy());
  }
}
