import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

/** To add a language: list it here and add its file in ./messages. */
export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** Catalogue tables hold this language themselves; the others have translation rows. */
export const DEFAULT_LOCALE: Locale = 'vi';

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

export function toLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** The first supported language of an Accept-Language header. */
export function localeFromHeader(header: string | undefined): Locale {
  const wanted = (header ?? '')
    .split(',')
    .map((part) => part.trim().slice(0, 2).toLowerCase());
  return toLocale(wanted.find(isLocale));
}

const requestLocale = new AsyncLocalStorage<Locale>();

/** The language of the screen that sent the current request. */
export function currentLocale(): Locale {
  return requestLocale.getStore() ?? DEFAULT_LOCALE;
}

export function runWithLocale<T>(locale: Locale, run: () => T): T {
  return requestLocale.run(locale, run);
}

export function localeMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  res.vary('Accept-Language');
  runWithLocale(localeFromHeader(req.headers['accept-language']), next);
}
