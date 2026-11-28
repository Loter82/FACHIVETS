import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { CustomerStatsService } from './customer-stats.service';
import { DataSourceResolverService } from './data-source-resolver.service';

@Module({
  imports: [PrismaModule],
  providers: [DataSourceResolverService, CustomerStatsService],
  exports: [DataSourceResolverService, CustomerStatsService],
})
export class SharedUniproModule {}
