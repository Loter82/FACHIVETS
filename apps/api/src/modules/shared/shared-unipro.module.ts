import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { SalesFactsService } from './sales-facts.service';
import { DataSourceResolverService } from './data-source-resolver.service';

@Module({
  imports: [PrismaModule],
  providers: [DataSourceResolverService, SalesFactsService],
  exports: [DataSourceResolverService, SalesFactsService],
})
export class SharedUniproModule {}
