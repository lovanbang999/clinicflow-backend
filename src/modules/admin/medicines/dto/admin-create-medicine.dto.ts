import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsNumber,
  Min,
  IsOptional,
  MaxLength,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class AdminCreateMedicineDto {
  @ApiProperty({ example: 'MED-0001', description: 'Unique medicine code' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  code: string;

  @ApiProperty({ example: 'Paracetamol', description: 'Generic/chemical name' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  genericName: string;

  @ApiProperty({
    required: false,
    example: 'Panadol Extra',
    description: 'Commercial/brand name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  brandName?: string;

  @ApiProperty({ required: false, example: '500mg' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  concentration?: string;

  @ApiProperty({ required: false, example: 'Tablet / Viên nén' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  dosageForm?: string;

  @ApiProperty({ required: false, default: 'viên' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  defaultUnit?: string;

  @ApiProperty({
    example: 1000,
    minimum: 0,
    description: 'Default retail price per unit',
  })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultPrice: number;

  @ApiProperty({ required: false, default: true })
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  isActive?: boolean;

  @ApiProperty({ example: 500, minimum: 0, description: 'Stock quantity' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  stockQuantity: number;

  @ApiProperty({ required: false, example: 'Take after meals' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  notes?: string;

  @ApiProperty({ required: false, example: 'VD-21342-14' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  registrationNumber?: string;

  @ApiProperty({ required: false, example: 'Paracetamol 500mg, Caffeine 65mg' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  ingredients?: string;

  @ApiProperty({ required: false, example: 'Drowsiness, dry mouth' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  sideEffects?: string;

  @ApiProperty({ required: false, example: 'Do not use with alcohol' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  warnings?: string;

  @ApiProperty({ required: false, example: 'Sanofi' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  manufacturerBrand?: string;

  @ApiProperty({ required: false, example: 'Vietnam' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  country?: string;

  @ApiProperty({ required: false, example: 'https://example.com/med.png' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  imageUrl?: string;

  @ApiProperty({
    required: false,
    example: 'Adults: 1-2 tablets every 4-6 hours',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  usage?: string;

  @ApiProperty({ required: false, example: 'Pain relief, fever reduction' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  uses?: string;
}
