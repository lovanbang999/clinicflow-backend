import {
  ApiProperty,
  ApiPropertyOptional,
  IntersectionType,
  PartialType,
} from '@nestjs/swagger';
import {
  AllergyStatus,
  PaymentMethod,
  RecordRetention,
  VisitOutcome,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Id, OneOf, Text, Whole, Yes } from 'src/common/dto/fields';
import { ORGAN_SYSTEMS } from 'src/core/visits/record-check';
import { CreatePrescriptionDto } from 'src/modules/medical-records/dto/create-prescription.dto';
import { SaveDiagnosisDto } from 'src/modules/medical-records/dto/save-diagnosis.dto';
import { SaveSymptomsDto } from 'src/modules/medical-records/dto/save-symptoms.dto';

const MAX_LINES = 50;

export class QueueQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @ApiPropertyOptional({ description: 'Today when empty' })
  @IsOptional()
  @IsDateString()
  date?: string;
}

export class OpenVisitDto {
  @ApiProperty()
  @IsUUID()
  patientProfileId: string;

  @ApiProperty()
  @IsUUID()
  doctorId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  urgent?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pregnant?: boolean;

  @Text({ optional: true, description: 'Why the patient came' })
  patientNotes?: string;

  @ApiPropertyOptional({
    description: 'Services the patient came for, instead of a consultation',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LINES)
  @IsUUID('4', { each: true })
  serviceIds?: string[];
}

export class PriorityDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  urgent?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  pregnant?: boolean;
}

export class VitalsDto {
  @ApiPropertyOptional({ example: '120/80' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  bloodPressure?: string;

  @Whole({ min: 50, max: 260, optional: true })
  systolic?: number;

  @Whole({ min: 20, max: 160, optional: true })
  diastolic?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(300)
  heartRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(100)
  respiratoryRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(30)
  @Max(45)
  temperature?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(100)
  spO2?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(0.3)
  @Max(500)
  weightKg?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(20)
  @Max(260)
  heightCm?: number;

  @Yes({ optional: true, description: 'Unusual numbers were measured again' })
  confirmed?: boolean;
}

/** What goes with the patient to another hospital. */
export const TRANSFER_REASONS = [
  'BEYOND_CAPABILITY',
  'TECHNICAL_LEVEL',
  'PATIENT_REQUEST',
] as const;

export class TransferLetterDto {
  @Text({ max: TEXT_LIMIT.LONG })
  condition: string;

  @Text({ max: TEXT_LIMIT.LONG })
  treatment: string;

  @Text({ max: TEXT_LIMIT.LONG, optional: true })
  plan?: string;

  @OneOf(['AMBULANCE_115', 'RECEIVER_AMBULANCE', 'ON_OWN'])
  transport: string;

  @Yes({ optional: true })
  emergency?: boolean;

  @Text({ max: TEXT_LIMIT.SHORT, optional: true })
  companion?: string;

  @Text({ max: TEXT_LIMIT.SHORT, optional: true })
  contact?: string;
}

@ValidatorConstraint({ name: 'organExam' })
class OrganExam implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.entries(value).every(
        ([system, text]) =>
          (ORGAN_SYSTEMS as readonly string[]).includes(system) &&
          typeof text === 'string' &&
          text.length <= TEXT_LIMIT.LONG,
      )
    );
  }

  defaultMessage(): string {
    return `Expected text for some of: ${ORGAN_SYSTEMS.join(', ')}`;
  }
}

export class DiagnosisDto {
  @ApiProperty({ example: 'J06.9' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  code: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.NOTE)
  name: string;
}

/** Form 15/BV-01. Fields that are not sent keep their value. */
export class SaveRecordDto extends IntersectionType(
  PartialType(SaveSymptomsDto),
  PartialType(SaveDiagnosisDto),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(100)
  respiratoryRate?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  familyHistory?: string;

  @ApiPropertyOptional({ example: { heart: 'T1, T2 đều rõ' } })
  @IsOptional()
  @Validate(OrganExam)
  organExam?: Record<string, string>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  preliminaryDiagnosis?: string;

  @ApiPropertyOptional({ type: [DiagnosisDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DiagnosisDto)
  secondaryDiagnoses?: DiagnosisDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.LONG)
  advice?: string;

  @ApiPropertyOptional({ enum: RecordRetention })
  @IsOptional()
  @IsEnum(RecordRetention)
  retention?: RecordRetention;

  @ApiPropertyOptional({ enum: VisitOutcome })
  @IsOptional()
  @IsEnum(VisitOutcome)
  outcome?: VisitOutcome;

  @OneOf(TRANSFER_REASONS, { optional: true })
  transferReason?: string;

  @ApiPropertyOptional({ type: TransferLetterDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TransferLetterDto)
  transferLetter?: TransferLetterDto;

  @Whole({ optional: true, description: 'The version that was on the screen' })
  version?: number;
}

export class OrderDto {
  @ApiProperty()
  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({ description: 'The doctor who will do it' })
  @IsOptional()
  @IsUUID()
  performedBy?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  note?: string;

  @ApiPropertyOptional({ description: 'Another laboratory' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  sentOutTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedAt?: string;

  @Text({ optional: true, description: 'Already ordered in this visit: why' })
  repeatReason?: string;

  @Text({ optional: true, description: 'An X-ray although pregnant: why' })
  radiationReason?: string;
}

export class OrdersDto {
  @ApiProperty({ type: [OrderDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => OrderDto)
  items: OrderDto[];
}

export class TakeDto {
  @ApiPropertyOptional({
    description: 'Before every result is in, when one has arrived',
  })
  @IsOptional()
  @IsBoolean()
  early?: boolean;
}

export class ReasonDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.NOTE)
  reason: string;
}

export class ReferralDto {
  @ApiProperty()
  @IsUUID()
  doctorId: string;

  @ApiProperty({
    description: 'true: only an opinion. false: that doctor takes over',
  })
  @IsBoolean()
  back: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  question?: string;
}

export class NotesDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.LONG)
  notes: string;
}

export class DoctorDto {
  @ApiProperty()
  @IsUUID()
  doctorId: string;
}

export class ReplacePrescriptionDto extends CreatePrescriptionDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.NOTE)
  reason: string;
}

export class SignDto {
  @ApiPropertyOptional({
    description: 'Straight to a hospital: nobody waits at the cash desk',
  })
  @IsOptional()
  @IsBoolean()
  emergencyTransfer?: boolean;
}

export class AddendumDto extends ReasonDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.LONG)
  content: string;
}

const MEDICINE_STEPS = ['READY', 'DISPENSED', 'ELSEWHERE'] as const;

export class MedicineStepDto {
  @ApiProperty({ enum: MEDICINE_STEPS })
  @IsIn(MEDICINE_STEPS)
  status: (typeof MEDICINE_STEPS)[number];

  @Yes({
    optional: true,
    description: 'With DISPENSED: the patient said their own name and birthday',
  })
  identityChecked?: boolean;
}

export class ChargeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  name: string;

  @ApiProperty({ description: 'Whole dong' })
  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  unitPrice: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  quantity?: number;
}

/** Screens translate these. */
export const DISCOUNT_REASONS = [
  'HARDSHIP',
  'STAFF_FAMILY',
  'REGULAR_PATIENT',
  'CLINIC_MISTAKE',
  'OTHER',
] as const;

export class DiscountDto {
  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(100)
  percent: number;

  @ApiProperty({ enum: DISCOUNT_REASONS })
  @IsIn(DISCOUNT_REASONS)
  reason: (typeof DISCOUNT_REASONS)[number];
}

export class DiscountRequestDto extends DiscountDto {
  @Text({ optional: true })
  note?: string;
}

export class MedicineQuestionDto {
  @Text({ max: TEXT_LIMIT.SHORT })
  medicineName: string;

  @Text({ min: 5 })
  question: string;
}

export class AnswerDto {
  @Text()
  answer: string;
}

/** Insurance is not offered: this clinic has no contract with the fund. */
const METHODS = [
  PaymentMethod.CASH,
  PaymentMethod.BANK_TRANSFER,
  PaymentMethod.CARD,
];

export class ReceiptDto {
  @ApiProperty()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  chargeIds: string[];

  @ApiProperty({
    description: 'The total the cashier saw. Refused when it has changed',
  })
  @IsInt()
  @Min(0)
  amount: number;

  @ApiProperty({ enum: METHODS })
  @IsIn(METHODS)
  method: PaymentMethod;

  @Whole({ optional: true, description: 'Cash the patient handed over' })
  cashGiven?: number;

  @Id({ optional: true, description: 'Makes sending twice harmless' })
  idempotencyKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.SHORT)
  transactionRef?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  note?: string;
}

export class AllergyDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_LIMIT.SHORT)
  substance: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT_LIMIT.NOTE)
  reaction?: string;
}

export class SaveAllergiesDto {
  @ApiProperty({ enum: AllergyStatus })
  @IsEnum(AllergyStatus)
  status: AllergyStatus;

  @ApiPropertyOptional({ type: [AllergyDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => AllergyDto)
  items?: AllergyDto[];
}
