import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Actor, Public, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { AgentsService } from './agents.service.js';

@Controller('api')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Public()
  @Post('enroll')
  enroll(@Body() body: JsonBody) {
    return this.agents.enroll(body);
  }

  @Post('enroll-tokens')
  @RequirePermission('agents.manage')
  createToken(@Body() body: JsonBody, @Actor() actor: string) {
    return this.agents.createToken(body.name ?? body.label, body.ttlMin, actor);
  }

  @Post('agents/:id/revoke')
  @RequirePermission('agents.manage')
  @HttpCode(200)
  async revoke(@Param('id') id: string, @Actor() actor: string) {
    await this.agents.revoke(id, actor);
    return { ok: true };
  }
}
