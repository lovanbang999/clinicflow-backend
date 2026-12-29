import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { from, Observable, switchMap } from 'rxjs';
import { currentLocale, DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { hasPermission } from 'src/common/permissions/permissions';
import { RequestWithUser } from 'src/common/types/express';
import { CatalogueTranslationsService } from './catalogue-translations.service';
import { translateResponse } from './translate-response';

/** Puts the names of the catalogue into the language of the screen. */
@Injectable()
export class TranslateInterceptor implements NestInterceptor {
  constructor(private readonly translations: CatalogueTranslationsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { user } = context.switchToHttp().getRequest<RequestWithUser>();
    const locale = currentLocale();
    const isEditor = hasPermission(user, 'catalog.edit', 'staff.manage');
    if (locale === DEFAULT_LOCALE && !isEditor) return next.handle();

    return next.handle().pipe(
      switchMap((data: unknown) =>
        from(
          (async () => {
            if (typeof data !== 'object' || data === null) return data;
            if (data instanceof StreamableFile) return data;
            const texts = await this.translations.all();
            return texts.size
              ? translateResponse(data, texts, locale, isEditor)
              : data;
          })(),
        ),
      ),
    );
  }
}
