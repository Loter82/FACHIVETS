import {
  Body,
  Controller,
  Get,
  HttpCode,
  Logger,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { SyncEntity } from '@prisma/client';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { DataSourceResolverService } from '@/modules/shared/data-source-resolver.service';
import { SyncSchedulerService } from '../application/sync-scheduler.service';
import { UniproSyncService } from '../application/unipro-sync.service';
import { fetchOutboundIp } from '../infrastructure/outbound-ip';
import { RunEntitySyncDto } from './dto/sync.dto';

@ApiTags('sync')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sync')
export class SyncController {
  private readonly logger = new Logger(SyncController.name);

  constructor(
    private readonly sync: UniproSyncService,
    private readonly scheduler: SyncSchedulerService,
    private readonly resolver: DataSourceResolverService,
  ) {}

  /**
   * Легкий статус синку по дефолтному джерелу тенанта — для дашборду.
   * Повертає sourceId, час останньої успішної синхронізації і активний job.
   */
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get('last-sync')
  async lastSync(@CurrentUser() user: JwtPayload) {
    const sourceId = await this.resolver.resolve(user.tenantId);
    return this.sync.getLastSyncSummary(user.tenantId, sourceId);
  }

  /**
   * Стартувати повний синк по дефолтному джерелу тенанта.
   * Обробка йде у фоновій promise-таску прямо в цьому Node-процесі —
   * не залежимо від BullMQ/Redis. Клієнт побачить прогрес через
   * GET /sync/last-sync (runFullSync створює SyncJob-рядки для кожної
   * сутності по черзі).
   */
  @Roles('OWNER', 'ADMIN')
  @HttpCode(202)
  @Post('trigger')
  async trigger(@CurrentUser() user: JwtPayload) {
    const sourceId = await this.resolver.resolve(user.tenantId);
    // Fire-and-forget: не блокуємо HTTP-відповідь.
    void this.sync.runFullSync(user.tenantId, sourceId).catch((err) => {
      // Помилки конкретних entity-jobs логуються всередині runEntitySync;
      // тут — тільки на випадок неочікуваного падіння всього ланцюга.
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `Background full-sync failed for tenant=${user.tenantId} source=${sourceId}: ${msg}`,
      );
    });
    return { sourceId };
  }

  /** Адреса для білого списку брандмауера SQL-сервера; null — не вдалося визначити. */
  @Roles('OWNER', 'ADMIN')
  @Get('outbound-ip')
  async outboundIp(): Promise<{ ip: string | null }> {
    return { ip: await fetchOutboundIp().catch(() => null) };
  }

  /** Зведений статус по сутностях + лічильники mirror-таблиць. */
  @Roles('OWNER', 'ADMIN', 'MANAGER')
  @Get(':sourceId/status')
  status(@CurrentUser() user: JwtPayload, @Param('sourceId') sourceId: string) {
    return this.sync.getStatus(user.tenantId, sourceId);
  }

  /** Журнал останніх синхронізаційних завдань. */
  @Roles('OWNER', 'ADMIN', 'MANAGER')
  @Get(':sourceId/jobs')
  jobs(
    @CurrentUser() user: JwtPayload,
    @Param('sourceId') sourceId: string,
    @Query('limit') limit?: string,
  ) {
    const n = limit ? Math.min(Math.max(Number(limit), 1), 200) : 30;
    return this.sync.getJobs(user.tenantId, sourceId, n);
  }

  /** Запустити синхронізацію однієї сутності (синхронно, без черги). */
  @Roles('OWNER', 'ADMIN')
  @Post(':sourceId/run')
  run(
    @CurrentUser() user: JwtPayload,
    @Param('sourceId') sourceId: string,
    @Body() dto: RunEntitySyncDto,
  ) {
    return this.sync.runEntitySync(user.tenantId, sourceId, dto.entity as SyncEntity);
  }

  /** Запустити повну синхронізацію всіх довідників + документів (синхронно). */
  @Roles('OWNER', 'ADMIN')
  @Post(':sourceId/run-all')
  runAll(@CurrentUser() user: JwtPayload, @Param('sourceId') sourceId: string) {
    return this.sync.runFullSync(user.tenantId, sourceId);
  }

  /**
   * Поставити задачу повного синку в BullMQ-чергу і повернутися одразу.
   * Використовуйте з UI, коли не хочеться тримати HTTP-запит хвилини.
   */
  @Roles('OWNER', 'ADMIN')
  @Post(':sourceId/enqueue')
  async enqueue(@CurrentUser() user: JwtPayload, @Param('sourceId') sourceId: string) {
    const jobId = await this.scheduler.triggerNow(user.tenantId, sourceId);
    return { jobId };
  }
}
