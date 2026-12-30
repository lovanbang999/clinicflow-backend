import { IncidentKind } from '@prisma/client';
import { IsDateString } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Id, OneOf, Text, Yes } from 'src/common/dto/fields';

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

export class DiseaseReportedDto {
  @Text({
    max: SHORT,
    min: 3,
    description: 'Phone, form or system, and to whom',
  })
  how: string;
}
