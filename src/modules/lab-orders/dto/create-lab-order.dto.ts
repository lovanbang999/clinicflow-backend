import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class CreateLabOrderDto {
  @ApiProperty({
    description: 'Booking ID',
    example: 'uuid-booking-id',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  bookingId: string;

  @ApiProperty({
    description: 'Name of the test',
    example: 'Xét nghiệm máu tổng quát (CBC)',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  testName: string;

  @ApiProperty({
    description: 'Description or notes for the test',
    example: 'Chú ý đường huyết',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.LONG)
  testDescription?: string;

  @ApiPropertyOptional({
    description: 'Link strictly to a service catalog item for billing',
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.SHORT)
  serviceId?: string;

  @ApiPropertyOptional({
    description:
      'Assign to a specific technician. If omitted, system auto-routes by technician specialization.',
    example: 'uuid-technician-id',
  })
  @IsString()
  @IsOptional()
  @MaxLength(TEXT_LIMIT.SHORT)
  assignedTechnicianId?: string;
}
