import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { CampaignSenderService } from '../application/campaign-sender.service';
import { MAX_PHOTO_BYTES } from '../application/campaign-validation';
import { CampaignsService } from '../application/campaigns.service';
import { CampaignBodyDto, UpdateCampaignDto } from './dto/campaign.dto';

/** Мінімальний опис завантаженого файлу (multer у пам'яті); @types/multer не підключено. */
export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

/** Мінімум від express-відповіді, який потрібен для віддачі фото. */
export interface PhotoResponse {
  set(headers: Record<string, string>): unknown;
  send(body: Buffer): unknown;
}

@ApiTags('campaigns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'ADMIN')
@Controller('campaigns')
export class CampaignsController {
  constructor(
    private readonly campaigns: CampaignsService,
    private readonly sender: CampaignSenderService,
  ) {}

  @Get()
  list(@CurrentUser() user: JwtPayload) {
    return this.campaigns.list(user.tenantId);
  }

  // Статичні маршрути оголошені ДО ':id', інакше 'goods' потрапить у параметр.
  @Get('goods/search')
  searchGoods(@CurrentUser() user: JwtPayload, @Query('q') q = '') {
    return this.campaigns.searchGoods(user.tenantId, q);
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CampaignBodyDto) {
    return this.campaigns.create(user.tenantId, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() dto: UpdateCampaignDto) {
    return this.campaigns.update(user.tenantId, id, dto);
  }

  @Delete(':id')
  async remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.campaigns.remove(user.tenantId, id);
    return { ok: true };
  }

  @Post(':id/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_PHOTO_BYTES } }))
  async setPhoto(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @UploadedFile() file?: UploadedPhoto,
  ) {
    if (!file) throw new BadRequestException('Додайте файл зображення (поле file)');
    await this.campaigns.setPhoto(user.tenantId, id, file);
    return { ok: true };
  }

  @Delete(':id/photo')
  async clearPhoto(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.campaigns.clearPhoto(user.tenantId, id);
    return { ok: true };
  }

  @Get(':id/photo')
  async getPhoto(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Res() res: PhotoResponse) {
    const { bytes, mime } = await this.campaigns.getPhoto(user.tenantId, id);
    res.set({ 'Content-Type': mime, 'Cache-Control': 'private, max-age=300' });
    res.send(bytes);
  }

  @Post(':id/copy')
  copy(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.campaigns.copy(user.tenantId, id);
  }

  @Post(':id/test')
  test(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.sender.sendTest(user.tenantId, id);
  }

  @Post(':id/send')
  send(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.sender.start(user.tenantId, id);
  }
}
