import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Auth, type AuthContext, Public, SignedIn } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { AuthService } from './auth.service.js';

@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('session')
  session(@Req() req: Request) {
    return this.auth.session(req);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: JsonBody, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(body, req, res);
  }

  @Public()
  @Post('dev-login')
  @HttpCode(200)
  devLogin(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.devLogin(req, res);
  }

  @SignedIn()
  @Post('logout')
  @HttpCode(200)
  async logout(@Auth() auth: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth, res);
    return { ok: true };
  }

  @SignedIn()
  @Post('password')
  @HttpCode(200)
  password(@Auth() auth: AuthContext, @Body() body: JsonBody, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.changePassword(auth, body, req, res);
  }
}
