import { PartialType, OmitType } from '@nestjs/swagger';
import { MedicineKind, PerformerType, PricedKind } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, OneOf, Text, Whole, Yes } from 'src/common/dto/fields';

const { SHORT, NOTE, LONG } = TEXT_LIMIT;

export class NewPriceDto {
  @OneOf(Object.values(PricedKind))
  kind: PricedKind;

  @Id()
  refId: string;

  @Whole({ min: 1, description: 'In dong' })
  price: number;

  @Day({ optional: true, description: 'Today when left out' })
  effectiveFrom?: string;
}

/** One measured value of a test and what is normal for it. */
export class ParameterDto {
  @Text({ max: SHORT, optional: true, description: 'Kept on later changes' })
  code?: string;

  @Text({ max: SHORT })
  name: string;

  @Text({ max: SHORT, optional: true })
  nameEn?: string;

  @Text({ max: 20 })
  unit: string;

  @IsOptional()
  @IsNumber()
  low?: number;

  @IsOptional()
  @IsNumber()
  high?: number;
}

export class NewServiceDto {
  @Text({ max: SHORT, min: 2 })
  name: string;

  @Whole({ min: 1 })
  price: number;

  @Id({ optional: true })
  categoryId?: string;

  @Text({ max: LONG, optional: true, description: 'What patients read' })
  description?: string;

  @Text({ max: NOTE, optional: true })
  preparationNotes?: string;

  @Whole({ min: 1, max: 600, optional: true })
  durationMinutes?: number;

  @OneOf(Object.values(PerformerType), { optional: true })
  performerType?: PerformerType;

  @Whole({ max: 24, optional: true })
  fastingHours?: number;

  @Yes({ optional: true })
  bookableOnline?: boolean;

  @Yes({ optional: true })
  radiation?: boolean;

  @Yes({ optional: true })
  needsSample?: boolean;

  @Yes({ optional: true })
  isProcedure?: boolean;

  @Yes({ optional: true })
  invasive?: boolean;

  @Yes({ optional: true })
  usesMedicine?: boolean;

  @Whole({ max: 240, optional: true })
  observeMinutes?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ParameterDto)
  parameters?: ParameterDto[];
}

/** No price: that has a history of its own, see PricesService. */
export class ServiceChangeDto extends PartialType(
  OmitType(NewServiceDto, ['price'] as const),
) {
  @Yes({ optional: true })
  isActive?: boolean;
}

export class NewMedicineDto {
  @Text({ max: SHORT, optional: true, description: 'Made up when left out' })
  code?: string;

  @Text({ max: SHORT, min: 2, description: 'Name of the substance' })
  genericName: string;

  @Text({ max: SHORT, optional: true })
  brandName?: string;

  @Text({ max: SHORT, optional: true })
  concentration?: string;

  @Text({ max: SHORT, optional: true })
  dosageForm?: string;

  @Text({ max: SHORT })
  defaultUnit: string;

  @Whole({ min: 1 })
  price: number;

  @OneOf(Object.values(MedicineKind), { optional: true })
  kind?: MedicineKind;

  @Text({ max: SHORT, optional: true })
  registrationNumber?: string;

  @Text({ max: LONG, optional: true, description: 'Compared with allergies' })
  ingredients?: string;

  @Text({ max: SHORT, optional: true })
  manufacturerBrand?: string;

  @Text({ max: SHORT, optional: true })
  country?: string;

  @Text({ max: LONG, optional: true })
  uses?: string;

  @Text({ max: LONG, optional: true })
  usage?: string;

  @Text({ max: LONG, optional: true })
  sideEffects?: string;

  @Text({ max: LONG, optional: true })
  warnings?: string;
}

export class MedicineChangeDto extends PartialType(
  OmitType(NewMedicineDto, ['price'] as const),
) {
  @Yes({ optional: true })
  isActive?: boolean;
}

export class MedicineQueryDto {
  @Text({ max: SHORT, optional: true })
  search?: string;

  @Type(() => Number)
  @Whole({ min: 1, max: 10_000, optional: true })
  page?: number;
}
