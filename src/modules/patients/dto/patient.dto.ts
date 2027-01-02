import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Gender, MessageChannel } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { RELATIONS } from 'src/common/constants/relations.const';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, Id, OneOf, Text, Yes } from 'src/common/dto/fields';
import { MERGE_FIELDS, MergeField } from 'src/core/visits/patient-merge';

const { SHORT, NOTE } = TEXT_LIMIT;
const PHONE = /^0\d{9}$/;

export class PatientSearchDto {
  @Text({ max: SHORT, optional: true })
  search?: string;
}

export class RelativeDto {
  @Text({ max: SHORT, min: 2 })
  fullName: string;

  @OneOf(RELATIONS)
  relation: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(PHONE)
  phone?: string;

  @Yes({ optional: true, description: 'Decides for a child' })
  isGuardian?: boolean;
}

export class NewPatientDto {
  @Text({ max: SHORT, min: 2 })
  fullName: string;

  @Day()
  dateOfBirth: string;

  @OneOf(Object.values(Gender))
  gender: Gender;

  @ApiPropertyOptional({ description: 'Not needed for a child' })
  @IsOptional()
  @Matches(PHONE)
  phone?: string;

  @ApiPropertyOptional({ description: '12 digits' })
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @Matches(/^\d{12}$/)
  nationalId?: string;

  @Text({ max: NOTE, optional: true })
  address?: string;

  @ApiPropertyOptional({ type: [RelativeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => RelativeDto)
  relatives?: RelativeDto[];

  @Yes({
    optional: true,
    description: 'Families share a phone: this is another person',
  })
  sharesPhone?: boolean;
}

export class PatientDetailsDto extends PartialType(NewPatientDto) {
  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @IsEmail()
  email?: string;

  @Text({ max: SHORT, optional: true })
  occupation?: string;

  @Text({ max: SHORT, optional: true })
  workplace?: string;

  @Text({ max: SHORT, optional: true })
  ethnicity?: string;

  @Text({ max: SHORT, optional: true })
  nationality?: string;

  @Text({ max: SHORT, optional: true })
  emergencyContactName?: string;

  @Text({ max: 20, optional: true })
  emergencyContactPhone?: string;

  @Text({ max: SHORT, optional: true })
  emergencyContactRelation?: string;

  @Yes({ optional: true, description: 'Told how the clinic uses their data' })
  dataNotice?: boolean;

  @Yes({ optional: true })
  allowsReminders?: boolean;

  @OneOf(Object.values(MessageChannel), { optional: true })
  messageChannel?: MessageChannel;

  @Yes({ optional: true })
  allowsStatistics?: boolean;
}

export class VerifyFamilyDto {
  @Text({ min: 3, description: 'Which papers were compared' })
  note: string;

  @Yes({ optional: true, description: 'Needed from 18 on, in person' })
  agrees?: boolean;
}

export class PairDto {
  @Id()
  keptId: string;

  @Id()
  goneId: string;
}

export class MergePatientsDto extends PairDto {
  @ApiProperty({ enum: MERGE_FIELDS, isArray: true })
  @IsArray()
  @IsIn(MERGE_FIELDS, { each: true })
  take: MergeField[];

  @Text({ min: 5 })
  reason: string;

  @Yes({ description: 'Compared the identity papers of both' })
  papersChecked: boolean;
}
