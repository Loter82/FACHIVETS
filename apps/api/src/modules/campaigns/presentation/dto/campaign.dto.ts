import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

/** Поля поста; зміст (товари, посилання, довжини) остаточно перевіряє CampaignsService. */
export class CampaignBodyDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  body?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  linkUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  linkLabel?: string;

  @IsOptional()
  @IsArray()
  items?: unknown[];
}

export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  body?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  linkUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  linkLabel?: string;

  @IsOptional()
  @IsArray()
  items?: unknown[];
}
