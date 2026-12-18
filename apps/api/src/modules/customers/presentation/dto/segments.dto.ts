import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { SegmentKey, ValueTier } from '@unipro-crm/shared-types';

export class SegmentsQueryDto {
  @IsOptional()
  @IsIn(['new', 'active', 'cooling', 'sleeping', 'lost'])
  segment?: SegmentKey;

  @IsOptional()
  @IsIn(['A', 'B', 'C'])
  tier?: ValueTier;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @IsOptional()
  @IsString()
  sourceId?: string;
}
