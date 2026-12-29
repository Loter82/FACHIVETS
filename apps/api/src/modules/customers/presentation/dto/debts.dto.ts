import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { DebtFilter, DebtSort } from '@unipro-crm/shared-types';

const DEBT_SORT_VALUES: DebtSort[] = ['debt', 'lastPayment', 'lastPurchase', 'name'];
const DEBT_FILTER_VALUES: DebtFilter[] = ['all', 'd10', 'd20', 'd30', 'never'];

export class DebtListQueryDto {
  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(DEBT_SORT_VALUES)
  sort?: DebtSort;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  @IsOptional()
  @IsIn(DEBT_FILTER_VALUES)
  filter?: DebtFilter;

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
}

export class DebtDetailQueryDto {
  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  pageSize?: number;
}
