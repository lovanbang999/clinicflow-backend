import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsNumber,
  Min,
  IsOptional,
  MaxLength,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class AdminUpdateMedicineDto {
  @ApiProperty({ required: false, example: 'MED-0001' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  code?: string;

  @ApiProperty({ required: false, example: 'Paracetamol' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  genericName?: string;

  @ApiProperty({ required: false, example: 'Panadol Extra' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  brandName?: string;

  @ApiProperty({ required: false, example: '500mg' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  concentration?: string;

  @ApiProperty({ required: false, example: 'Tablet' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  dosageForm?: string;

  @ApiProperty({ required: false, default: 'viên' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  defaultUnit?: string;

  @ApiProperty({ required: false, example: 1000, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  defaultPrice?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  isActive?: boolean;

  @ApiProperty({ required: false, example: 500, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  stockQuantity?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  registrationNumber?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  ingredients?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  sideEffects?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  warnings?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  manufacturerBrand?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  country?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  imageUrl?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  usage?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.REPORT)
  uses?: string;
}
