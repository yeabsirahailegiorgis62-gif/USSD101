import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { AdminAuthGuard } from '../../common/guards/admin-auth.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { UpdateProfileDto } from './dto/user.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    const profile = await this.usersService.getMe(user.userId);
    return okResponse('Profile retrieved', profile);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
  ) {
    const updated = await this.usersService.updateMe(user.userId, dto);
    return okResponse('Profile updated', updated);
  }

  @Get()
  @UseGuards(AdminAuthGuard)
  async listActivated() {
    const users = await this.usersService.listActivatedUsers();
    return okResponse('Activated users retrieved', users);
  }
}

