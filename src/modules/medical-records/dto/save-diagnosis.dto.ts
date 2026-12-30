import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  ValidateIf,
  MaxLength,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { VisitOutcome } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class SaveDiagnosisDto {
  @ApiPropertyOptional({ enum: VisitOutcome })
  @IsOptional()
  @IsEnum(VisitOutcome)
  outcome?: VisitOutcome;

  @ApiPropertyOptional({ description: 'Where a transferred patient goes' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  transferTo?: string;

  @ApiPropertyOptional({ description: 'Why the patient is transferred' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  transferReason?: string;

  @ApiPropertyOptional({ description: 'ICD-10 code e.g. "M54.5"' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  diagnosisCode?: string;

  @ApiPropertyOptional({ description: 'Human-readable diagnosis name' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  diagnosisName?: string;

  @ApiPropertyOptional({ description: 'Treatment plan' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  treatmentPlan?: string;

  @ApiPropertyOptional({ description: "Doctor's notes" })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  doctorNotes?: string;

  @ApiPropertyOptional({
    description: 'Follow-up date (ISO date string)',
    example: '2026-04-15',
  })
  @ValidateIf((o: SaveDiagnosisDto) => o.followUpDate !== '')
  @IsOptional()
  @IsDateString()
  followUpDate?: string;

  @ApiPropertyOptional({ description: 'Follow-up instructions' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  followUpNote?: string;
}
