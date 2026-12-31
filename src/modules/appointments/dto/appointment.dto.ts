import { ApiProperty } from '@nestjs/swagger';
import { CallResult, DayPart, RequestStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Clock, Day, Id, OneOf, Text, Yes } from 'src/common/dto/fields';

export class PeriodDto {
  @Day()
  from: string;

  @Day()
  to: string;
}

export class SlotDto {
  @Id()
  doctorId: string;

  @Day()
  date: string;

  @Clock()
  startTime: string;
}

export class RescheduleDto extends SlotDto {
  @Text({ optional: true })
  reason?: string;
}

export class NewAppointmentDto extends SlotDto {
  @Id()
  patientProfileId: string;

  @Id({ optional: true })
  serviceId?: string;

  @Text({ optional: true, max: TEXT_LIMIT.NOTE })
  note?: string;
}

// ── Services asked for on the website ─────────────────────────────────────

export class NewRequestDto extends SlotDto {
  @Id({ optional: true, description: 'A relative. Empty: the account holder' })
  patientProfileId?: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(10)
  @IsUUID('4', { each: true })
  serviceIds: string[];

  @Yes()
  hasSymptoms: boolean;

  @Yes({ optional: true })
  mayBePregnant?: boolean;

  @Yes({ optional: true })
  hasDiabetes?: boolean;

  @Text({ optional: true })
  note?: string;
}

export class RequestQueryDto {
  @OneOf(Object.values(RequestStatus), { optional: true })
  status?: RequestStatus;
}

export class ConfirmRequestDto {
  @Text({ optional: true, description: 'What was said on the phone' })
  callNote?: string;
}

export const DECISIONS = [
  'APPROVED',
  'CHANGED',
  'POSTPONED',
  'DECLINED',
] as const;

export class DecisionDto {
  @Id()
  itemId: string;

  @OneOf(DECISIONS)
  decision: (typeof DECISIONS)[number];

  @Id({ optional: true, description: 'With CHANGED: what to do instead' })
  changedToServiceId?: string;

  @Text({ optional: true, description: 'Everything but APPROVED needs one' })
  reason?: string;
}

export class ReviewRequestDto {
  @ApiProperty({ type: [DecisionDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => DecisionDto)
  items: DecisionDto[];
}

// ── Calls ─────────────────────────────────────────────────────────────────

export class CallAttemptDto {
  @OneOf(Object.values(CallResult))
  result: CallResult;

  @Text({ optional: true })
  note?: string;
}

// ── Leave ─────────────────────────────────────────────────────────────────

export class LeavePeriodDto {
  @Id({ optional: true, description: 'Empty: the whole clinic is closed' })
  doctorId?: string;

  @Day()
  from: string;

  @Day()
  to: string;

  @OneOf(Object.values(DayPart), {
    optional: true,
    description: 'Empty: the whole day',
  })
  part?: DayPart;
}

export class NewLeaveDto extends LeavePeriodDto {
  @Text({ min: 3 })
  reason: string;
}
