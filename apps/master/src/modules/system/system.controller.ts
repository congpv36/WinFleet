import { Controller, Get } from '@nestjs/common';
import { Public } from '../../common/auth.js';

@Public()
@Controller('api')
export class SystemController {
  @Get('health')
  health() {
    return { ok: true };
  }
}
