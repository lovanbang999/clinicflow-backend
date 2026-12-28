import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { BookingStatus } from '@prisma/client';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class UpdateBookingStatusDto {
  @ApiProperty({
    description: 'New booking status',
    enum: BookingStatus,
    example: BookingStatus.CONFIRMED,
  })
  @IsEnum(BookingStatus, { message: 'Invalid booking status' })
  status: BookingStatus;

  @ApiProperty({
    description: 'Reason for status change (optional)',
    example: 'Patient requested cancellation',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  reason?: string;

  @ApiProperty({
    description: 'Doctor notes (optional)',
    example: 'Patient checked in early',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  doctorNotes?: string;
}
