import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';
import { Day, Text, Whole, Yes } from 'src/common/dto/fields';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

const { SHORT, NOTE, LONG } = TEXT_LIMIT;

export class SendOutDto {
  @Text({ max: SHORT, min: 2 })
  place: string;

  @Text({ max: SHORT, optional: true })
  carrier?: string;

  @Day({ optional: true })
  expectedAt?: string;
}

export class MeasuredValueDto {
  @Text({ max: 40 })
  code: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  value: number;
}

export class ResultDto {
  @ApiPropertyOptional({ type: [MeasuredValueDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => MeasuredValueDto)
  values?: MeasuredValueDto[];

  @Text({ max: LONG, optional: true })
  resultText?: string;

  @Text({ max: LONG, optional: true })
  specialistNote?: string;

  @Yes({ optional: true })
  isAbnormal?: boolean;

  @ApiPropertyOptional({ description: 'Files from POST /upload/lab-result' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @Matches(/^\/lab-files\/[0-9a-f]{32}\.[a-z]{3,4}$/, { each: true })
  files?: string[];

  @Text({
    max: NOTE,
    optional: true,
    description: 'Cannot wait: the doctor is told at once',
  })
  critical?: string;
}

export class RedoOrderDto {
  @Yes({ description: 'The patient has to give another sample' })
  newSample: boolean;

  @Text({ max: NOTE, min: 3 })
  reason: string;
}

export class CalledDto {
  @Text({ max: SHORT, min: 2 })
  to: string;

  @Text({ max: SHORT, min: 2 })
  how: string;

  @Yes()
  readBack: boolean;
}

export class AcknowledgeDto {
  @Text({ max: NOTE, min: 3 })
  action: string;

  @Yes({ optional: true, description: 'In front of everybody else' })
  first?: boolean;
}

export class UsedMedicineDto {
  @Text({ max: SHORT })
  name: string;

  @Text({ max: SHORT, optional: true })
  dose?: string;

  @Text({ max: SHORT, optional: true })
  lot?: string;

  @Day({ optional: true })
  expiry?: string;
}

export class ProcedureDto {
  @Yes({ description: 'The patient said their own name and date of birth' })
  identityChecked: boolean;

  @Text({ max: SHORT, optional: true })
  consentBy?: string;

  @Text({ max: SHORT, optional: true })
  consentRelation?: string;

  @Text({ max: LONG, min: 3 })
  note: string;

  @Whole({ max: 240, optional: true })
  observeMinutes?: number;

  @ApiPropertyOptional({ type: [UsedMedicineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => UsedMedicineDto)
  medicines?: UsedMedicineDto[];
}

export class EndObservationDto {
  @Text({ max: NOTE, optional: true })
  reaction?: string;

  @Text({ max: NOTE, optional: true })
  earlyReason?: string;
}

export class ExplainDto {
  @Text({ max: LONG })
  explanation: string;
}
