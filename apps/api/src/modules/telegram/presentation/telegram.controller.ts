import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { SubscribersService } from '../application/subscribers.service';
import { TelegramApiService } from '../infrastructure/telegram-api.service';
import { SetApprovedDto } from './dto/telegram.dto';

@ApiTags('telegram')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'ADMIN')
@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly api: TelegramApiService,
    private readonly subscribers: SubscribersService,
  ) {}

  @Get('status')
  status() {
    return { enabled: this.api.enabled };
  }

  @Get('subscribers')
  list(@CurrentUser() user: JwtPayload) {
    return this.subscribers.list(user.tenantId);
  }

  @Patch('subscribers/:id')
  async setApproved(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: SetApprovedDto,
  ) {
    await this.subscribers.setApproved(user.tenantId, id, dto.approved);
    return { ok: true };
  }
}
