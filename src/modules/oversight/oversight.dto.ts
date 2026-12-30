import { DataRequestKind } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsNumber,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, OneOf, Text, Whole, Yes } from 'src/common/dto/fields';

const { NOTE, LONG } = TEXT_LIMIT;

export class ReviewedDto {
  @Text({ max: NOTE, description: 'Key of the finding' })
  key: string;
}

export class LimitDto {
  @Id()
  id: string;

  @IsOptional()
  @IsNumber()
  low?: number;

  @IsOptional()
  @IsNumber()
  high?: number;
}

/** All of them at once: the signature covers the whole list. */
export class LimitsDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => LimitDto)
  limits: LimitDto[];
}

export class SignedQueryDto {
  @Type(() => Number)
  @Whole({ min: 1, max: 10_000, optional: true })
  page?: number;
}

export class DutyDto {
  @Yes()
  isDone: boolean;
}

export class NewDataRequestDto {
  @Id()
  patientProfileId: string;

  @OneOf(Object.values(DataRequestKind))
  kind: DataRequestKind;

  @Text({ max: LONG, min: 5 })
  detail: string;

  @Day({ optional: true, description: 'Today when left out' })
  receivedOn?: string;
}

export class DataRequestDoneDto {
  @OneOf(['DONE', 'REFUSED'])
  status: 'DONE' | 'REFUSED';

  @Text({ max: LONG, min: 5 })
  result: string;
}
