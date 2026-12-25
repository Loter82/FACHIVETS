import { IsBoolean } from 'class-validator';

export class SetApprovedDto {
  @IsBoolean()
  approved!: boolean;
}
