import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class ReviewEmergencyAccessDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  note?: string;
}
