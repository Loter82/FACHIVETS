import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { BotPollerService } from './application/bot-poller.service';
import { PartnerMatchService } from './application/partner-match.service';
import { SalesFeedService } from './application/sales-feed.service';
import { SubscribersService } from './application/subscribers.service';
import { TelegramApiService } from './infrastructure/telegram-api.service';
import { TelegramController } from './presentation/telegram.controller';

@Module({
  imports: [PrismaModule],
  controllers: [TelegramController],
  providers: [TelegramApiService, PartnerMatchService, SubscribersService, SalesFeedService, BotPollerService],
  exports: [SalesFeedService, TelegramApiService, SubscribersService],
})
export class TelegramModule {}
