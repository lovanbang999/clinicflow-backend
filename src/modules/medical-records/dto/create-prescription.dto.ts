import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FREQUENCY_CODES,
  ROUTE_CODES,
  TIMING_CODES,
} from 'src/common/constants/prescription-codes.const';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class PrescriptionItemDto {
  @ApiPropertyOptional({
    example: 'visit-service-order-uuid',
    description:
      'ID of the specific service order this prescription relates to',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  visitServiceOrderId?: string;

  @ApiPropertyOptional({
    example: 'lab-order-uuid',
    description: 'ID of the specific lab order this prescription relates to',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  labOrderId?: string;

  @ApiProperty({ example: 'Ibuprofen' })
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  medicineName: string;

  @ApiProperty({ example: '400mg' })
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  dosage: string;

  @ApiProperty({ example: '3 lần/ngày' })
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  frequency: string;

  @ApiPropertyOptional({ enum: ROUTE_CODES })
  @IsOptional()
  @IsIn(ROUTE_CODES)
  routeCode?: string;

  @ApiPropertyOptional({ enum: FREQUENCY_CODES })
  @IsOptional()
  @IsIn(FREQUENCY_CODES)
  frequencyCode?: string;

  @ApiPropertyOptional({ enum: TIMING_CODES })
  @IsOptional()
  @IsIn(TIMING_CODES)
  timingCode?: string;

  @ApiPropertyOptional({ example: 7 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  durationDays?: number;

  @ApiProperty({ example: 21 })
  @IsInt()
  @IsPositive()
  quantity: number;

  @ApiPropertyOptional({ example: 'viên' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  unit?: string;

  @ApiPropertyOptional({ example: 'Uống sau ăn' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  instructions?: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @ApiPropertyOptional({ example: 'medicine-uuid' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  medicineId?: string;

  @ApiPropertyOptional({ example: 15000 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}

export class CreatePrescriptionDto {
  @ApiPropertyOptional({ description: 'General prescription notes' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  notes?: string;

  @ApiProperty({ type: [PrescriptionItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemDto)
  items: PrescriptionItemDto[];
}
