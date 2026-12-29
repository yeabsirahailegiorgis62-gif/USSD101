import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { okResponse } from '../../common/dto/api-response.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

@Controller('messages')
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  async listMyMessages(@CurrentUser() user: AuthenticatedUser) {
    const messages = await this.notificationsService.listForUser(user.userId);
    return okResponse('Messages retrieved', messages);
  }

  @Get(':id')
  async getMessage(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const message = await this.notificationsService.getForUser(id, user.userId);
    return okResponse('Message retrieved', message);
  }

  @Patch(':id/read')
  async markRead(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const updated = await this.notificationsService.markAsRead(id, user.userId);
    return okResponse('Message marked as read', updated);
  }
}

