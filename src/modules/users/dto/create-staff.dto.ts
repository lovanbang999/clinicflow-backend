import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StaffRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { NormalizeEmail } from 'src/common/decorators/normalize-email.decorator';

/** Form fields left empty arrive as ''. */
const EmptyToUndefined = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  );

/** There is no password here: the server makes a temporary one. */
export class CreateStaffDto {
  @NormalizeEmail()
  @ApiProperty({ example: 'huong.nt@sclinic.tech' })
  @IsEmail({}, { message: 'Invalid email format' })
  @MaxLength(254)
  email: string;

  @NormalizeEmail()
  @ApiProperty({ example: 'huong.nt', description: 'Used to sign in' })
  @Matches(/^[a-z0-9][a-z0-9._-]{2,49}$/, {
    message:
      'Username needs 3 to 50 letters, digits, dots, dashes or underscores',
  })
  username: string;

  @ApiProperty({ example: 'Nguyễn Thị Hương' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName: string;

  @ApiPropertyOptional({ example: '0912345678' })
  @EmptyToUndefined()
  @IsOptional()
  @Matches(/^(\+84|0)[0-9]{9,10}$/, {
    message: 'Invalid Vietnamese phone number format',
  })
  phone?: string;

  @ApiProperty({ enum: StaffRole, isArray: true })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(StaffRole, { each: true })
  roles: StaffRole[];

  @ApiPropertyOptional({
    description:
      'Practising certificate, required for doctors, nurses, technicians and the clinical lead',
  })
  @EmptyToUndefined()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  licenseNumber?: string;

  @ApiPropertyOptional({ example: '2020-05-15' })
  @EmptyToUndefined()
  @IsOptional()
  @IsDateString()
  licenseIssuedAt?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
