import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';

export class SetApprovedDto {
  @IsBoolean()
  approved!: boolean;

  /** Схвалити підписника з телефоном без прив'язки як співробітника (стрічка всіх продажів). */
  @IsOptional()
  @IsBoolean()
  asStaff?: boolean;
}

export class LinkSubscriberDto {
  @IsOptional()
  @IsBoolean()
  unlink?: boolean;

  @IsOptional()
  @IsString()
  dataSourceId?: string;

  @IsOptional()
  @IsInt()
  partnerExternalId?: number;
}
