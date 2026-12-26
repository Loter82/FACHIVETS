import { BadRequestException, Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { PartnerMatchService } from '../application/partner-match.service';
import { SubscribersService } from '../application/subscribers.service';
import { TelegramApiService } from '../infrastructure/telegram-api.service';
import { LinkSubscriberDto, SetApprovedDto } from './dto/telegram.dto';

@ApiTags('telegram')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'ADMIN')
@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly api: TelegramApiService,
    private readonly subscribers: SubscribersService,
    private readonly match: PartnerMatchService,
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
    await this.subscribers.setApproved(user.tenantId, id, dto.approved, { asStaff: dto.asStaff });
    return { ok: true };
  }

  @Get('partners/search')
  searchPartners(@CurrentUser() user: JwtPayload, @Query('q') q = '') {
    return this.match.search(user.tenantId, q);
  }

  @Patch('subscribers/:id/link')
  async link(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: LinkSubscriberDto,
  ) {
    if (dto.unlink) {
      await this.subscribers.link(user.tenantId, id, null);
    } else {
      if (!dto.dataSourceId || dto.partnerExternalId === undefined) {
        throw new BadRequestException('Потрібні dataSourceId і partnerExternalId');
      }
      await this.subscribers.link(user.tenantId, id, {
        dataSourceId: dto.dataSourceId,
        partnerExternalId: dto.partnerExternalId,
      });
    }
    return { ok: true };
  }
}
