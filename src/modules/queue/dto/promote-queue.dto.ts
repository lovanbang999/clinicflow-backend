import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, IsOptional, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class PromoteQueueDto {
  @ApiProperty({
    description: 'Booking ID to promote from queue',
    example: 'uuid-booking-id',
  })
  @IsUUID('4', { message: 'Invalid booking ID format' })
  bookingId: string;

  @ApiProperty({
    description: 'Reason for manual promotion (optional)',
    example: 'Emergency case',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  reason?: string;
}
