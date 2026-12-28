import { ApiProperty, PickType } from '@nestjs/swagger';
import {
  IsUUID,
  IsDateString,
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CreateOffDayDto {
  @ApiProperty({
    description: 'Doctor ID',
    example: 'uuid-doctor-id',
  })
  @IsUUID('4')
  @IsNotEmpty()
  doctorId: string;

  @ApiProperty({
    description: 'Date (YYYY-MM-DD)',
    example: '2024-12-26',
  })
  @IsDateString()
  @IsNotEmpty()
  date: string;

  @ApiProperty({
    description: 'Reason for off day',
    example: 'Holiday',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  reason?: string;

  @ApiProperty({
    description: 'If true, automatically cancel all affected appointments',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  cancelAffected?: boolean;
}

export class PreviewOffDayDto extends PickType(CreateOffDayDto, [
  'doctorId',
  'date',
]) {}
