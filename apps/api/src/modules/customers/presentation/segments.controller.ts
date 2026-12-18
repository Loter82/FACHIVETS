import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { JwtPayload } from '@unipro-crm/shared-types';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Roles } from '@/common/decorators/roles.decorator';
import { RolesGuard } from '@/common/guards/roles.guard';
import { JwtAuthGuard } from '@/modules/auth/infrastructure/guards/jwt-auth.guard';
import { SegmentsService } from '../application/segments.service';
import { SegmentsQueryDto } from './dto/segments.dto';

@ApiTags('segments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('segments')
export class SegmentsController {
  constructor(private readonly segments: SegmentsService) {}

  @Roles('OWNER', 'ADMIN', 'MANAGER', 'VIEWER')
  @Get()
  overview(@CurrentUser() user: JwtPayload, @Query() q: SegmentsQueryDto) {
    return this.segments.overview(user.tenantId, q);
  }
}
