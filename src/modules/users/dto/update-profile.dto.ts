import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsEnum,
  ValidateIf,
  IsDateString,
  MaxLength,
  Matches,
  IsNumber,
} from 'class-validator';
import { Gender } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

/** What people may change about themselves. Never the sign-in or the roles. */
export class UpdateProfileDto {
  @ApiProperty({
    description: 'User full name',
    example: 'John Doe',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(100)
  fullName?: string;

  @ApiProperty({
    description: 'User phone number',
    example: '0912345678',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @Matches(/^(\+84|0)[0-9]{9,10}$/, {
    message: 'Invalid Vietnamese phone number format',
  })
  phone?: string;

  @ApiProperty({
    description: 'Date of birth (YYYY-MM-DD)',
    example: '1990-05-15',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsDateString({}, { message: 'Invalid date format. Use YYYY-MM-DD' })
  dateOfBirth?: string;

  @ApiProperty({
    description: 'Gender',
    enum: Gender,
    example: Gender.MALE,
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsEnum(Gender, { message: 'Invalid gender value' })
  gender?: Gender;

  @ApiProperty({
    description: 'Address',
    example: '123 Main St, District 1, HCMC',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiProperty({
    description: 'Blood Type',
    example: 'A',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  bloodType?: string;

  @ApiProperty({
    description: 'Height in cm',
    example: 175.5,
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null)
  @IsNumber()
  heightCm?: number;

  @ApiProperty({
    description: 'Weight in kg',
    example: 68.2,
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null)
  @IsNumber()
  weightKg?: number;

  @ApiProperty({
    description: 'Allergies',
    example: 'Seafood, Peanut',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  allergies?: string;

  @ApiProperty({
    description: 'Chronic conditions',
    example: 'Hypertension',
    required: false,
  })
  @ValidateIf((o, v) => v !== undefined && v !== null && v !== '')
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  chronicConditions?: string;
}
