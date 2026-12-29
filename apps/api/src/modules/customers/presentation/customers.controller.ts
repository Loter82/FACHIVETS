import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { CustomersService } from '../application/customers.service';
import { DebtsService } from '../application/debts.service';
import {
  CustomerListQueryDto,
  CustomerMonthlyQueryDto,
  CustomerOrdersQueryDto,
  CustomerProfileQueryDto,
} from './dto/customer.dto';
import { DebtDetailQueryDto, DebtListQueryDto } from './dto/debts.dto';

@ApiTags('customers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly debtsService: DebtsService,
  ) {}

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get()
  list(@CurrentUser() user: JwtPayload, @Query() q: CustomerListQueryDto) {
    return this.customers.list(user.tenantId, q.sourceId, q);
  }

  // Маршрути боргів стоять ПЕРЕД :id, інакше /customers/debts потрапить у профіль клієнта.
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get('debts')
  debts(@CurrentUser() user: JwtPayload, @Query() q: DebtListQueryDto) {
    return this.debtsService.list(user.tenantId, q.sourceId, q);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get('debts/summary')
  debtSummary(@CurrentUser() user: JwtPayload, @Query('sourceId') sourceId?: string) {
    return this.debtsService.summary(user.tenantId, sourceId);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get('debts/:partnerId')
  debtDetail(
    @CurrentUser() user: JwtPayload,
    @Param('partnerId', ParseIntPipe) partnerId: number,
    @Query() q: DebtDetailQueryDto,
  ) {
    return this.debtsService.detail(user.tenantId, q.sourceId, partnerId, q);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get(':id')
  profile(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Query() q: CustomerProfileQueryDto,
  ) {
    return this.customers.profile(user.tenantId, q.sourceId, id);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get(':id/orders')
  orders(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Query() q: CustomerOrdersQueryDto,
  ) {
    return this.customers.orders(user.tenantId, q.sourceId, id, q.page, q.pageSize);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get(':id/orders/:docId')
  orderDetails(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('docId') docId: string,
    @Query() q: CustomerProfileQueryDto,
  ) {
    return this.customers.orderDetails(user.tenantId, q.sourceId, id, docId);
  }

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get(':id/monthly')
  monthly(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Query() q: CustomerMonthlyQueryDto,
  ) {
    return this.customers.monthly(user.tenantId, q.sourceId, id, {
      from: q.from,
      to: q.to,
      months: q.months,
    });
  }
}
