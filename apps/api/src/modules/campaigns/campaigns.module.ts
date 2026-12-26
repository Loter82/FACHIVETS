import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { TelegramModule } from '../telegram/telegram.module';
import { CampaignSenderService } from './application/campaign-sender.service';
import { CampaignsService } from './application/campaigns.service';
import { CampaignsController } from './presentation/campaigns.controller';

@Module({
  imports: [PrismaModule, TelegramModule],
  controllers: [CampaignsController],
  providers: [CampaignsService, CampaignSenderService],
})
export class CampaignsModule {}
