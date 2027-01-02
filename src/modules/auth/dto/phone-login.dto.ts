import { Gender } from '@prisma/client';
import { Matches } from 'class-validator';
import { TEXT_LIMIT } from 'src/common/constants/text-limit.const';
import { Day, OneOf, Text, Yes } from 'src/common/dto/fields';

export class PhoneDto {
  @Text({ max: 20, description: 'A Vietnamese mobile number' })
  phone: string;
}

export class PhoneCodeDto extends PhoneDto {
  @Matches(/^\d{6}$/)
  code: string;
}

export class NewAccountDto {
  @Matches(/^[0-9a-f]{64}$/)
  ticket: string;

  @Text({ max: TEXT_LIMIT.SHORT, min: 2 })
  fullName: string;

  @Day()
  dateOfBirth: string;

  @OneOf(Object.values(Gender))
  gender: Gender;

  @Yes({ description: 'Has read how the clinic uses their data' })
  agrees: boolean;

  @Yes({ optional: true })
  allowsReminders?: boolean;
}
