import { DiseaseCertainty, IncidentKind } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsDateString,
  IsString,
  MaxLength,
} from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, OneOf, Text, Yes } from 'src/common/dto/fields';

const { SHORT, LONG } = TEXT_LIMIT;

/** A: could have gone wrong. I: the patient died of it. */
export const INCIDENT_LEVELS = [...'ABCDEFGHI'];
export const SEVERE = ['G', 'H', 'I'];

export class NewIncidentDto {
  @OneOf(Object.values(IncidentKind))
  kind: IncidentKind;

  @OneOf(INCIDENT_LEVELS)
  level: string;

  @Id({ optional: true })
  visitId?: string;

  @Id({ optional: true })
  orderId?: string;

  @Id({ optional: true })
  patientProfileId?: string;

  @Text({ max: SHORT })
  place: string;

  @IsDateString()
  happenedAt: string;

  @Text({ max: SHORT, optional: true, description: 'Name and batch' })
  medicine?: string;

  @Text({ max: LONG, min: 10 })
  what: string;

  @Text({ max: LONG })
  action: string;

  @Text({ max: LONG, optional: true })
  suggestion?: string;

  @Yes({ optional: true })
  toldDoctor?: boolean;

  @Yes({ optional: true })
  toldPatient?: boolean;

  @Yes({ optional: true })
  toldFamily?: boolean;

  @Text({ max: SHORT, optional: true })
  witness?: string;
}

export class IncidentCallDto {
  @Text({ max: SHORT, min: 3 })
  to: string;

  @IsDateString()
  at: string;
}

/** What the lead finds out. Everything can wait, except when closing. */
export class IncidentReviewDto {
  @OneOf(INCIDENT_LEVELS)
  level: string;

  @Text({ max: LONG, optional: true })
  cause?: string;

  @Text({ max: LONG, optional: true })
  prevention?: string;

  @Id({ optional: true })
  responsibleId?: string;

  @Day({ optional: true })
  dueOn?: string;

  @Day({ optional: true })
  sentOn?: string;

  @Text({ max: SHORT, optional: true })
  sentTo?: string;

  @Yes({ optional: true })
  close?: boolean;
}

export const REPORT_WAYS = ['PHONE', 'IN_PERSON', 'ELECTRONIC'];

export class DiseaseReportedDto {
  @Day()
  onsetOn: string;

  @OneOf(Object.values(DiseaseCertainty))
  certainty: DiseaseCertainty;

  @Text({ max: LONG, optional: true })
  exposure?: string;

  @OneOf(REPORT_WAYS)
  how: string;

  @Text({ max: SHORT, min: 2, description: 'Who at the station took it' })
  receivedBy: string;
}

export class CaseCodeDto {
  @Text({ max: SHORT, min: 3 })
  code: string;
}

export class DiseaseReasonDto {
  @Text({ max: LONG, min: 5 })
  reason: string;
}

export class DiseaseListDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(10, { each: true })
  codes: string[];
}
