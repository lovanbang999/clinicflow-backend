import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsString,
  IsEnum,
  IsOptional,
  MinLength,
  MaxLength,
  Matches,
  IsNotEmpty,
} from 'class-validator';
import { UserRole } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { NormalizeEmail } from 'src/common/decorators/normalize-email.decorator';

export class CreateUserDto {
  @NormalizeEmail()
  @ApiProperty({
    description: 'User email address',
    example: 'john.doe@example.com',
  })
  @IsEmail({}, { message: 'Invalid email format' })
  @IsNotEmpty()
  email: string;

  @ApiProperty({
    description: 'User password (min 8 characters)',
    example: 'SecurePassword123!',
    minLength: 8,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(TEXT_LIMIT.PASSWORD)
  password: string;

  @ApiProperty({
    description: 'User full name',
    example: 'John Doe',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @ApiProperty({
    description: 'User phone number',
    example: '+84912345678',
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[1-9]\d{1,14}$/, {
    message: 'Invalid phone number format',
  })
  phone?: string;

  @ApiProperty({
    description: 'User role',
    enum: UserRole,
    example: UserRole.PATIENT,
  })
  @IsEnum(UserRole)
  @IsNotEmpty()
  role: UserRole;

  // Optional Doctor Profile fields (if role is DOCTOR)
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ each: true })
  @MaxLength(TEXT_LIMIT.SHORT, { each: true })
  specialties?: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString({ each: true })
  @MaxLength(TEXT_LIMIT.SHORT, { each: true })
  qualifications?: string[];

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  bio?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  yearsOfExperience?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  consultationFee?: number;
}
