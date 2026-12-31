import { ApiPropertyOptional } from '@nestjs/swagger';
import { Gender, MessageChannel } from '@prisma/client';
import { IsOptional, Matches } from 'class-validator';
import { RELATIONS } from 'src/common/constants/relations.const';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Clock, Day, Id, OneOf, Text, Yes } from 'src/common/dto/fields';

const { SHORT, NOTE, LONG } = TEXT_LIMIT;

export class NewPersonDto {
  @Text({ max: SHORT, min: 2 })
  fullName: string;

  @Day()
  dateOfBirth: string;

  @OneOf(Object.values(Gender))
  gender: Gender;

  @ApiPropertyOptional({ description: 'Not needed for a child' })
  @IsOptional()
  @Matches(/^0\d{9}$/)
  phone?: string;

  @OneOf(RELATIONS)
  relation: string;
}

export class NewTimeDto {
  @Id({ description: 'The same doctor, or another one' })
  doctorId: string;

  @Day()
  date: string;

  @Clock()
  startTime: string;
}

export class MyAppointmentDto extends NewTimeDto {
  @Id()
  patientProfileId: string;

  @Text({ optional: true, max: NOTE, description: 'Why they come' })
  reason?: string;
}

/** Codes, so the front desk reads the reason in its own language. */
export const CANCEL_REASONS = [
  'BUSY',
  'FEELS_BETTER',
  'ELSEWHERE',
  'OTHER',
] as const;

export class CancelDto {
  @OneOf(CANCEL_REASONS)
  reason: (typeof CANCEL_REASONS)[number];
}

export class ReportAllergyDto {
  @Id()
  patientProfileId: string;

  @Text({ max: SHORT, min: 2 })
  substance: string;

  @Text({ max: NOTE, optional: true })
  reaction?: string;
}

export class ConsentsDto {
  @Yes()
  allowsReminders: boolean;

  @OneOf(Object.values(MessageChannel), { optional: true })
  messageChannel?: MessageChannel;

  @Yes()
  allowsStatistics: boolean;
}

/** What somebody can ask for alone, without coming to the clinic. */
export const MY_REQUEST_KINDS = ['COPY', 'CORRECT', 'DELETE'] as const;

export class MyDataRequestDto {
  @OneOf(MY_REQUEST_KINDS)
  kind: (typeof MY_REQUEST_KINDS)[number];

  @Text({ max: LONG, min: 5 })
  detail: string;
}
