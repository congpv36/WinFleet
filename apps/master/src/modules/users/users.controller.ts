import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { Actor, Auth, type AuthContext, RequirePermission } from '../../common/auth.js';
import type { JsonBody } from '../../common/body.js';
import { AppError } from '../../common/app-error.js';
import { UsersService } from './users.service.js';

@Controller('api/users')
@RequirePermission('users.manage')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list() {
    return this.users.list();
  }

  @Post()
  create(@Body() body: JsonBody, @Actor() actor: string) {
    return this.users.create(body, actor);
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: JsonBody, @Auth() auth: AuthContext, @Actor() actor: string) {
    return this.users.update(id, body, auth.user, actor);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(@Param('id') id: string, @Auth() auth: AuthContext, @Actor() actor: string) {
    if (id === auth.user.id) throw new AppError(409, 'own_password', 'Đổi mật khẩu của chính mình ở trang Cài đặt');
    return this.users.resetPassword(id, actor);
  }
}
