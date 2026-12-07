import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { AverageCostService } from './average-cost.service';
import { SalesFactsService } from './sales-facts.service';
import { DataSourceResolverService } from './data-source-resolver.service';

@Module({
  imports: [PrismaModule],
  providers: [DataSourceResolverService, SalesFactsService, AverageCostService],
  exports: [DataSourceResolverService, SalesFactsService],
})
export class SharedUniproModule {}
