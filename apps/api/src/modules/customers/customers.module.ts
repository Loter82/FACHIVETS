import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { SharedUniproModule } from '../shared/shared-unipro.module';
import { CustomersService } from './application/customers.service';
import { DebtsService } from './application/debts.service';
import { SegmentsService } from './application/segments.service';
import { SegmentsController } from './presentation/segments.controller';
import { CustomersController } from './presentation/customers.controller';

@Module({
  imports: [PrismaModule, SharedUniproModule],
  controllers: [CustomersController, SegmentsController],
  providers: [CustomersService, SegmentsService, DebtsService],
})
export class CustomersModule {}
