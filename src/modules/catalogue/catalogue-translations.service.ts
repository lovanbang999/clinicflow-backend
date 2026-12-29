import { Injectable, NotFoundException } from '@nestjs/common';
import { coded } from 'src/common/exceptions/coded';
import {
  DEFAULT_LOCALE,
  Locale,
  LOCALES,
  toLocale,
} from 'src/common/i18n/locale';
import { PrismaService } from 'src/core/database/prisma/prisma.service';

export const CATALOGUE_TYPES = [
  'service',
  'category',
  'room',
  'doctor',
  'medicine',
] as const;
export type CatalogueType = (typeof CATALOGUE_TYPES)[number];
export type TranslatedFields = Record<string, string | null>;

/** The texts of each table that exist once per language. The first one is required. */
export const TRANSLATED_FIELDS: Record<CatalogueType, readonly string[]> = {
  service: ['name', 'description', 'preparationNotes'],
  category: ['name', 'description'],
  room: ['name', 'notes'],
  doctor: ['bio'],
  medicine: ['usage', 'uses', 'sideEffects', 'warnings'],
};

type ByLocale = Partial<Record<Locale, TranslatedFields>>;
interface Row {
  id: string;
  locale: string;
  fields: TranslatedFields;
}

/** Other servers may change a translation too, so the copy in memory is short-lived. */
const CACHE_MS = 60_000;

/**
 * Names and texts of the catalogue in the languages besides Vietnamese.
 * Every id is a UUID, so one map from id to texts serves all tables, and
 * responses can be translated in one place: see TranslateInterceptor.
 */
@Injectable()
export class CatalogueTranslationsService {
  private cache?: { expires: number; map: Promise<Map<string, ByLocale>> };

  constructor(private readonly prisma: PrismaService) {}

  all(): Promise<Map<string, ByLocale>> {
    if (!this.cache || this.cache.expires < Date.now()) {
      const map = this.load();
      this.cache = { expires: Date.now() + CACHE_MS, map };
      // A failed load must not be remembered
      map.catch(() => (this.cache = undefined));
    }
    return this.cache.map;
  }

  /** The name of one entry, or undefined when only the Vietnamese one exists. */
  async nameOf(
    id: string | null | undefined,
    locale: Locale,
  ): Promise<string | undefined> {
    if (!id || locale === DEFAULT_LOCALE) return undefined;
    return (await this.all()).get(id)?.[locale]?.name ?? undefined;
  }

  async save(
    type: CatalogueType,
    id: string,
    locale: Locale,
    values: TranslatedFields,
  ) {
    const names = TRANSLATED_FIELDS[type];
    const fields = Object.fromEntries(
      names.map((name) => [name, values[name]?.trim() || null]),
    );
    const isEmpty = names.every((name) => !fields[name]);
    const parentId = type === 'doctor' ? await this.doctorProfileId(id) : id;

    const table = this.table(type);
    const key = { [table.key]: parentId, locale };
    if (isEmpty) {
      await table.model.deleteMany({ where: key });
    } else {
      await table.model.upsert({
        where: { [`${table.key}_locale`]: key },
        create: { ...key, ...fields },
        update: fields,
      });
    }
    this.cache = undefined;
    return { id, locale, fields: isEmpty ? null : fields };
  }

  /** Active entries that still show Vietnamese to readers of another language. */
  async missing() {
    const lacks = (locale: string) => ({ translations: { none: { locale } } });
    const wanted = LOCALES.filter((locale) => locale !== DEFAULT_LOCALE);
    const perLocale = await Promise.all(
      wanted.map(async (locale) => {
        const select = { id: true, name: true };
        const orderBy = { name: 'asc' } as const;
        const active = { isActive: true, ...lacks(locale) };
        const [services, categories, rooms, doctors] = await Promise.all([
          this.prisma.service.findMany({ where: active, select, orderBy }),
          this.prisma.category.findMany({ where: active, select, orderBy }),
          this.prisma.room.findMany({ where: active, select, orderBy }),
          this.prisma.doctorProfile.findMany({
            where: { bio: { not: null }, ...lacks(locale) },
            select: { userId: true, user: { select: { fullName: true } } },
          }),
        ]);
        const list = (
          type: CatalogueType,
          rows: { id: string; name: string }[],
        ) => rows.map(({ id, name }) => ({ type, id, name, locale }));
        return [
          ...list('service', services),
          ...list('category', categories),
          ...list('room', rooms),
          ...list(
            'doctor',
            doctors.map((d) => ({ id: d.userId, name: d.user.fullName })),
          ),
        ];
      }),
    );
    const items = perLocale.flat();
    return { count: items.length, items };
  }

  private async doctorProfileId(userId: string): Promise<string> {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) {
      throw new NotFoundException(coded('USER.NOT_FOUND', 'Doctor not found'));
    }
    return profile.id;
  }

  private table(type: CatalogueType) {
    // The five delegates have the same two methods but unrelated types
    const pick = (model: unknown, key: string) => ({
      key,
      model: model as {
        upsert(args: object): Promise<unknown>;
        deleteMany(args: object): Promise<unknown>;
      },
    });
    switch (type) {
      case 'service':
        return pick(this.prisma.serviceTranslation, 'serviceId');
      case 'category':
        return pick(this.prisma.categoryTranslation, 'categoryId');
      case 'room':
        return pick(this.prisma.roomTranslation, 'roomId');
      case 'doctor':
        return pick(this.prisma.doctorProfileTranslation, 'doctorProfileId');
      case 'medicine':
        return pick(this.prisma.medicineTranslation, 'medicineId');
    }
  }

  private async load(): Promise<Map<string, ByLocale>> {
    const [services, categories, rooms, doctors, medicines] = await Promise.all(
      [
        this.prisma.serviceTranslation.findMany(),
        this.prisma.categoryTranslation.findMany(),
        this.prisma.roomTranslation.findMany(),
        this.prisma.doctorProfileTranslation.findMany({
          include: { doctorProfile: { select: { userId: true } } },
        }),
        this.prisma.medicineTranslation.findMany(),
      ],
    );
    const row = (type: CatalogueType, id: string, source: object): Row => {
      const values = source as Record<string, string | null>;
      return {
        id,
        locale: String(values.locale),
        fields: Object.fromEntries(
          TRANSLATED_FIELDS[type].map((name) => [name, values[name]]),
        ),
      };
    };
    const rows = [
      ...services.map((r) => row('service', r.serviceId, r)),
      ...categories.map((r) => row('category', r.categoryId, r)),
      ...rooms.map((r) => row('room', r.roomId, r)),
      // Doctors appear both as a profile and as the person
      ...doctors.flatMap((r) => [
        row('doctor', r.doctorProfileId, r),
        row('doctor', r.doctorProfile.userId, r),
      ]),
      ...medicines.map((r) => row('medicine', r.medicineId, r)),
    ];
    const map = new Map<string, ByLocale>();
    for (const { id, locale, fields } of rows) {
      map.set(id, { ...map.get(id), [toLocale(locale)]: fields });
    }
    return map;
  }
}
