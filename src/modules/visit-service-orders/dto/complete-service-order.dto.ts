import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { SpecialistFindings } from '../types/specialist-findings.types';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CompleteServiceOrderDto {
  @ApiPropertyOptional({
    description: 'Result text / findings from the procedure',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  resultText?: string;

  @ApiPropertyOptional({ description: 'URL of uploaded result file' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.URL)
  resultFileUrl?: string;

  @ApiPropertyOptional({ description: 'Whether the result is abnormal' })
  @IsOptional()
  @IsBoolean()
  isAbnormal?: boolean;

  @ApiPropertyOptional({ description: 'Note explaining the abnormality' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  abnormalNote?: string;

  @ApiPropertyOptional({
    description: 'Structured specialist examination findings',
  })
  @IsOptional()
  findings?: SpecialistFindings;
}
