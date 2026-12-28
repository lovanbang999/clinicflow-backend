import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsString,
  IsBoolean,
  IsOptional,
  IsArray,
  ValidateNested,
  IsNumber,
  IsDateString,
  IsNotEmpty,
  Min,
  MaxLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';

export class PrescriptionItemDto {
  @ApiProperty({
    description: 'Name of the medicine',
    example: 'Paracetamol',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  medicineName: string;

  @ApiProperty({
    description: 'Dosage instructions',
    example: '500mg',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  dosage: string;

  @ApiProperty({
    description: 'Frequency of intake',
    example: '3 times per day',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  frequency: string;

  @ApiProperty({
    description: 'Duration of treatment in days',
    example: 5,
    required: false,
  })
  @IsOptional()
  @IsNumber()
  durationDays?: number;

  @ApiProperty({
    description: 'Total quantity prescribed',
    example: 15,
  })
  @IsNumber()
  quantity: number;

  @ApiProperty({
    description: 'Unit of measure',
    example: 'tablets',
    default: 'viên',
  })
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  unit: string;

  @ApiProperty({
    description: 'Special instructions for the patient',
    example: 'Take after meals',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  instructions?: string;

  @ApiProperty({
    description: 'ID of the system medicine if selected',
    example: 'uuid-medicine-id',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  medicineId?: string;

  @ApiProperty({
    description: 'Unit price of the medicine',
    example: 15000,
    required: false,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}

export class CreateMedicalRecordDto {
  @ApiProperty({
    description: 'Linked Booking ID',
    example: 'uuid-booking-id',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  bookingId: string;

  @ApiProperty({
    description: 'Chief complaint (Reason for visit)',
    example: 'Fever and sore throat for 2 days',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  chiefComplaint?: string;

  @ApiProperty({
    description: 'Clinical findings from the examination',
    example: 'Temperature 38.5°C, inflamed tonsils',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  clinicalFindings?: string;

  @ApiProperty({
    description: 'ICD-10 Diagnosis Code',
    example: 'J03.9',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  diagnosisCode?: string;

  @ApiProperty({
    description: 'ICD-10 Diagnosis Name',
    example: 'Acute tonsillitis, unspecified',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  diagnosisName?: string;

  @ApiProperty({
    description: 'Proposed treatment plan',
    example: 'Rest, increased fluids, and antibiotic course',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  treatmentPlan?: string;

  @ApiProperty({
    description: 'Internal notes for the doctor',
    example: 'Monitor for secondary infections',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  doctorNotes?: string;

  @ApiProperty({
    description: 'Suggested follow-up date (YYYY-MM-DD)',
    example: '2024-12-30',
    required: false,
  })
  @IsOptional()
  @IsDateString()
  followUpDate?: string;

  @ApiProperty({
    description: 'Follow-up instructions or notes',
    example: 'Return if fever persists after 48h',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  followUpNote?: string;

  @ApiProperty({
    description: 'Flag to mark the consultation as finalized',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  isFinalized?: boolean;

  @ApiProperty({
    description:
      'Flag to complete the corresponding booking visit within the same transaction',
    example: true,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  completeVisit?: boolean;

  @ApiProperty({
    description: 'List of prescribed medicines',
    type: [PrescriptionItemDto],
    required: false,
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemDto)
  prescriptionItems?: PrescriptionItemDto[];
}
