import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { Locale, LOCALES } from 'src/common/i18n/locale';

export class UpdateLocaleDto {
  @ApiProperty({ enum: LOCALES, example: 'en' })
  @IsIn(LOCALES)
  locale: Locale;
}
