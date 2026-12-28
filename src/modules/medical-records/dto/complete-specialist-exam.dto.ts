import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { SpecialistFindings } from 'src/modules/visit-service-orders/types/specialist-findings.types';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CompleteSpecialistExamDto {
  @ApiProperty({ description: 'Result of specialist exam (Eye, Dental, ...)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.REPORT)
  resultText: string;

  @ApiPropertyOptional({ description: 'Additional notes from specialist' })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.LONG)
  doctorNotes?: string;

  @ApiPropertyOptional({ description: 'Assessment of abnormality' })
  @IsBoolean()
  @IsOptional()
  isAbnormal?: boolean;

  @ApiPropertyOptional({ description: 'Note about abnormality' })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.LONG)
  abnormalNote?: string;

  @ApiPropertyOptional({ description: 'Structural specialist exam results' })
  @IsObject()
  @IsOptional()
  findings?: SpecialistFindings;
}
