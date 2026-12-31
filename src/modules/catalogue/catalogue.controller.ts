import { ApiException } from 'src/common/exceptions/api.exception';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DEFAULT_LOCALE, isLocale } from 'src/common/i18n/locale';
import { RequirePermission } from 'src/common/permissions/require-permission.decorator';
import {
  CATALOGUE_TYPES,
  CatalogueTranslationsService,
  CatalogueType,
  TRANSLATED_FIELDS,
} from './catalogue-translations.service';
import { SaveTranslationDto } from './dto/save-translation.dto';

const TYPES = Object.fromEntries(CATALOGUE_TYPES.map((type) => [type, type]));

@ApiTags('catalogue')
@ApiBearerAuth('JWT-auth')
@RequirePermission('catalog.edit')
@Controller('catalogue/translations')
export class CatalogueController {
  constructor(private readonly translations: CatalogueTranslationsService) {}

  @Get('missing')
  @ApiOperation({ summary: 'Catalogue entries without a translation' })
  missing() {
    return this.translations.missing();
  }

  @Put(':type/:id/:locale')
  @ApiOperation({
    summary: 'Save the texts of one entry in one language',
    description:
      'Vietnamese is saved with the entry itself. Sending only empty texts removes the translation.',
  })
  save(
    @Param('type', new ParseEnumPipe(TYPES)) type: CatalogueType,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('locale') locale: string,
    @Body() dto: SaveTranslationDto,
  ) {
    if (!isLocale(locale) || locale === DEFAULT_LOCALE) {
      throw new ApiException('CATALOGUE.UNKNOWN_LANGUAGE');
    }
    const values = dto as Record<string, string>;
    const [required, ...others] = TRANSLATED_FIELDS[type];
    if (
      type !== 'medicine' &&
      !values[required]?.trim() &&
      others.some((name) => values[name]?.trim())
    ) {
      throw new ApiException('CATALOGUE.NAME_REQUIRED');
    }
    return this.translations.save(type, id, locale, values);
  }
}
