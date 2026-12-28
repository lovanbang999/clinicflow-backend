import {
  IsOptional,
  IsString,
  IsDateString,
  ValidateIf,
  MaxLength,
} from 'class-validator';
import { ApiProperty, PartialType } from '@nestjs/swagger';
import { BasePatientProfileDto } from './quick-create-patient.dto';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { NormalizeEmail } from 'src/common/decorators/normalize-email.decorator';

export class UpdatePatientProfileDto extends PartialType(
  BasePatientProfileDto,
) {
  @NormalizeEmail()
  @ApiProperty({ example: 'patient@example.com', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  email?: string;

  @ApiProperty({ example: 'HI12345678', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  insuranceNumber?: string;

  @ApiProperty({ example: 'Social Insurance VN', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  insuranceProvider?: string;

  @ApiProperty({ example: '2025-12-31', required: false })
  @ValidateIf(
    (o: UpdatePatientProfileDto) =>
      o.insuranceExpiry !== undefined &&
      o.insuranceExpiry !== null &&
      o.insuranceExpiry !== '',
  )
  @IsDateString()
  @IsOptional()
  insuranceExpiry?: string;

  @ApiProperty({ example: 'Peanuts, Penicillin', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  allergies?: string;

  @ApiProperty({ example: 'Diabetes Type 2', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  chronicConditions?: string;

  @ApiProperty({ example: 'Father has hypertension', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  familyHistory?: string;
}
