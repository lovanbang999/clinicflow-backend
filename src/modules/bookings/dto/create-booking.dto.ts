import { ApiProperty } from '@nestjs/swagger';
import {
  IsUUID,
  IsDateString,
  IsString,
  IsOptional,
  Matches,
  IsEnum,
  IsBoolean,
  MaxLength,
} from 'class-validator';
import { BookingSource, BookingPriority } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CreateBookingDto {
  @ApiProperty({
    description:
      'Patient Profile ID (hỗ trợ cả bệnh nhân có tài khoản và vãng lai)',
    example: 'uuid-patient-profile-id',
  })
  @IsUUID('4', { message: 'Invalid patient profile ID format' })
  patientProfileId: string;

  @ApiProperty({
    description: 'Doctor ID',
    example: 'uuid-doctor-id',
  })
  @IsUUID('4', { message: 'Invalid doctor ID format' })
  doctorId: string;

  @ApiProperty({
    description:
      'Service ID — optional cho walk-in (BS tư vấn sẽ xác định sau)',
    example: 'uuid-service-id',
    required: false,
  })
  @IsOptional()
  @IsUUID('4', { message: 'Invalid service ID format' })
  serviceId?: string;

  @ApiProperty({
    description: 'Booking date (YYYY-MM-DD)',
    example: '2024-12-25',
  })
  @IsDateString({}, { message: 'Invalid date format. Use YYYY-MM-DD' })
  bookingDate: string;

  @ApiProperty({
    description: 'Start time (HH:mm format) — required for pre-bookings',
    example: '09:00',
    required: false,
  })
  @IsOptional()
  @IsString()
  @Matches(/^([0-1][0-9]|2[0-3]):[0-5][0-9]$/, {
    message: 'Invalid time format. Use HH:mm (24-hour)',
  })
  startTime?: string;

  @ApiProperty({
    description:
      'Whether this is a pre-booking (slot reserved) or walk-in (queue)',
    example: true,
    required: false,
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  isPreBooked?: boolean;

  @ApiProperty({
    description: 'Booking source',
    enum: BookingSource,
    example: BookingSource.ONLINE,
    required: false,
  })
  @IsOptional()
  @IsEnum(BookingSource)
  source?: BookingSource;

  @ApiProperty({
    description: 'Priority level',
    enum: BookingPriority,
    example: BookingPriority.NORMAL,
    required: false,
  })
  @IsOptional()
  @IsEnum(BookingPriority)
  priority?: BookingPriority;

  @ApiProperty({
    description: 'Patient notes (optional)',
    example: 'I have symptoms of...',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  patientNotes?: string;
}
