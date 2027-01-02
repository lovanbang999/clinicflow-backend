import { ApiPropertyOptional } from '@nestjs/swagger';
import { DayOfWeek } from '@prisma/client';
import {
  ArrayUnique,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Clock, Text } from 'src/common/dto/fields';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class UpdateClinicProfileDto {
  @ApiPropertyOptional({ example: 'Seedwell Clinic Central' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  name?: string;

  @ApiPropertyOptional({ example: '123 Healthcare St, Medical City' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  address?: string;

  @ApiPropertyOptional({ example: '0123456789' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  phone?: string;

  @ApiPropertyOptional({ example: 'contact@sclinic.tech' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: 'MST-987654321' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  taxId?: string;

  @ApiPropertyOptional({ example: 'https://cdn.smartlink.com/logo.png' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.URL)
  logoUrl?: string;

  @Text({
    max: TEXT_LIMIT.SHORT,
    optional: true,
    description: 'Operating licence of the clinic',
  })
  licenseNumber?: string;

  @Text({
    max: TEXT_LIMIT.SHORT,
    optional: true,
    description: 'Code of the clinic in the national systems',
  })
  facilityCode?: string;

  @Text({
    max: TEXT_LIMIT.SHORT,
    optional: true,
    description: 'Where notifiable diseases are reported',
  })
  healthStationName?: string;

  @Text({ max: TEXT_LIMIT.SHORT, optional: true })
  healthStationPhone?: string;

  @ApiPropertyOptional({ enum: DayOfWeek, isArray: true })
  @IsOptional()
  @IsEnum(DayOfWeek, { each: true })
  @ArrayUnique()
  openDays?: DayOfWeek[];

  @Clock({ optional: true, description: 'Same on every open day' })
  openTime?: string;

  @Clock({ optional: true })
  closeTime?: string;
}
