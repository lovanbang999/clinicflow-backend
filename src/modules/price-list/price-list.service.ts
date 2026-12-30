import { HttpStatus, Injectable } from '@nestjs/common';
import { Medicine, MedicineKind, Prisma, Service } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { buildPagination, getSkip } from 'src/common/utils/pagination.util';
import { matchesSearch, toSearchTerm } from 'src/common/utils/search-text.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { AuditService } from 'src/modules/access/audit.service';
import { CatalogueCache } from './catalogue-cache';
import {
  MedicineChangeDto,
  MedicineQueryDto,
  NewMedicineDto,
  NewServiceDto,
  ParameterDto,
  ServiceChangeDto,
} from './price-list.dto';

type Tx = Prisma.TransactionClient;

const PER_PAGE = 20;
/** Registration numbers of supplements in Vietnam end in DKSP or the like. */
const SUPPLEMENT_NUMBER = /\u0110KSP|XNCB|\u0110KCB/iu;

const serviceRow = {
  category: { select: { id: true, name: true } },
  parameters: { orderBy: { sortOrder: 'asc' } },
} as const satisfies Prisma.ServiceInclude;

/** What the clinic offers. Things are stopped, never deleted: old bills name them. */
@Injectable()
export class PriceListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly audit: AuditService,
    private readonly cache: CatalogueCache,
  ) {}

  // ── Services ───────────────────────────────────────────────────────────

  async services() {
    const services = await this.prisma.service.findMany({
      where: { deletedAt: null },
      include: serviceRow,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return services.map((service) => ({
      ...service,
      price: Number(service.price),
    }));
  }

  async addService({ parameters, ...dto }: NewServiceDto) {
    this.checkService(dto);
    this.checkRanges(parameters);
    await this.requireFreeName(dto.name);
    const service = await this.prisma.service.create({
      data: {
        ...dto,
        durationMinutes: dto.durationMinutes ?? 15,
        tags: [],
        parameters: { create: this.withCodes(parameters ?? []) },
      },
    });
    await this.cache.clear();
    return this.service(service.id);
  }

  async changeService(
    id: string,
    { parameters, ...dto }: ServiceChangeDto,
    user: AuthUser,
  ) {
    const before = await this.service(id);
    this.checkService({ ...before, ...dto });
    this.checkRanges(parameters);
    if (dto.name && dto.name !== before.name) {
      await this.requireFreeName(dto.name, id);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.service.update({ where: { id }, data: dto });
      if (parameters) await this.saveParameters(tx, id, parameters);
    });
    await this.logActive(user, 'Service', before, dto.isActive);
    await this.cache.clear();
    return this.service(id);
  }

  private async service(id: string) {
    const service = await this.prisma.service.findUnique({
      where: { id },
      include: serviceRow,
    });
    if (!service) this.refuseUnknown();
    return { ...service, price: Number(service.price) };
  }

  /** A doctor decides about X-rays, never a click on the website. */
  private checkService(
    service: Partial<
      Pick<Service, 'radiation' | 'bookableOnline' | 'isProcedure'>
    >,
  ) {
    if (service.bookableOnline && (service.radiation || service.isProcedure)) {
      throw new ApiException(
        'CATALOGUE.NOT_ONLINE',
        'X-rays and procedures need the order of a doctor',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
  }

  private checkRanges(parameters: ParameterDto[] = []) {
    const wrong = parameters.find(
      (p) => p.low !== undefined && p.high !== undefined && p.low >= p.high,
    );
    if (wrong) {
      throw new ApiException(
        'CATALOGUE.RANGE',
        `${wrong.name}: the range is upside down`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        undefined,
        { name: wrong.name },
      );
    }
  }

  /** Codes tie a value to its range and its limits: made once, from the name. */
  private withCodes(parameters: ParameterDto[]) {
    const taken = new Set(parameters.flatMap((p) => p.code ?? []));
    return parameters.map((parameter, sortOrder) => {
      let { code } = parameter;
      if (!code) {
        const base =
          toSearchTerm(parameter.name)
            .replace(/[^a-z0-9]/g, '')
            .toUpperCase()
            .slice(0, 12) || 'VALUE';
        code = base;
        for (let i = 2; taken.has(code); i++) code = `${base}${i}`;
        taken.add(code);
      }
      return {
        ...parameter,
        code,
        low: parameter.low ?? null,
        high: parameter.high ?? null,
        sortOrder,
      };
    });
  }

  /** Another range or unit makes the signed limits meaningless: sign them again. */
  private async saveParameters(
    tx: Tx,
    serviceId: string,
    parameters: ParameterDto[],
  ) {
    const rows = this.withCodes(parameters);
    const before = await tx.serviceParameter.findMany({ where: { serviceId } });
    await tx.serviceParameter.deleteMany({
      where: { serviceId, code: { notIn: rows.map((r) => r.code) } },
    });
    for (const row of rows) {
      const old = before.find((p) => p.code === row.code);
      const isSame =
        old?.unit === row.unit &&
        (old.low === null ? null : Number(old.low)) === row.low &&
        (old.high === null ? null : Number(old.high)) === row.high;
      await tx.serviceParameter.upsert({
        where: { serviceId_code: { serviceId, code: row.code } },
        create: { ...row, serviceId },
        update: {
          ...row,
          ...(!isSame && { criticalSignedAt: null, criticalSignedById: null }),
        },
      });
    }
  }

  private async requireFreeName(name: string, id?: string) {
    const other = await this.prisma.service.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, id: { not: id } },
      select: { id: true },
    });
    if (!other) return;
    throw new ApiException(
      'CATALOGUE.NAME_TAKEN',
      'There is a service with this name',
      HttpStatus.CONFLICT,
    );
  }

  // ── Medicines ──────────────────────────────────────────────────────────

  async medicines({ search, page = 1 }: MedicineQueryDto) {
    const where = search ? matchesSearch(search) : {};
    const [medicines, total] = await Promise.all([
      this.prisma.medicine.findMany({
        where,
        orderBy: [{ isActive: 'desc' }, { genericName: 'asc' }, { id: 'asc' }],
        skip: getSkip(page, PER_PAGE),
        take: PER_PAGE,
      }),
      this.prisma.medicine.count({ where }),
    ]);
    const known = await this.withInteractions(medicines);
    return {
      medicines: medicines.map(({ defaultPrice, ...medicine }) => ({
        ...medicine,
        price: Number(defaultPrice),
        hasInteractionData: known.has(medicine.id),
      })),
      pagination: buildPagination(total, page, PER_PAGE),
    };
  }

  async addMedicine({ price, code, ...dto }: NewMedicineDto) {
    this.checkMedicine(dto.registrationNumber, dto.kind);
    const medicine = await this.unique(async () =>
      this.prisma.medicine.create({
        data: {
          ...dto,
          code:
            code ||
            formatSequenceCode(
              'TH-',
              await this.sequence.generateNextSequence('TH-'),
            ),
          defaultPrice: price,
        },
      }),
    );
    return { ...medicine, price };
  }

  async changeMedicine(id: string, dto: MedicineChangeDto, user: AuthUser) {
    const before = await this.prisma.medicine.findUnique({ where: { id } });
    if (!before) this.refuseUnknown();
    this.checkMedicine(
      dto.registrationNumber ?? before.registrationNumber,
      dto.kind ?? before.kind,
    );
    const { defaultPrice, ...medicine } = await this.unique(() =>
      this.prisma.medicine.update({ where: { id }, data: dto }),
    );
    await this.logActive(user, 'Medicine', before, dto.isActive);
    return { ...medicine, price: Number(defaultPrice) };
  }

  /** Nobody can sell a supplement as a drug by ticking the wrong box. */
  private checkMedicine(number?: string | null, kind?: MedicineKind) {
    if (kind === 'SUPPLEMENT' || !SUPPLEMENT_NUMBER.test(number ?? '')) return;
    throw new ApiException(
      'MEDICINE.IS_SUPPLEMENT',
      'This registration number belongs to a dietary supplement',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  /** The list of interactions is short: say which medicines it knows. */
  private async withInteractions(medicines: Medicine[]): Promise<Set<string>> {
    const pairs = await this.prisma.drugInteraction.findMany();
    const substances = [
      ...new Set(pairs.flatMap((p) => [p.one, p.other]).map(toSearchTerm)),
    ];
    return new Set(
      medicines
        .filter((m) =>
          substances.some((s) =>
            toSearchTerm(`${m.genericName} ${m.ingredients ?? ''}`).includes(s),
          ),
        )
        .map((m) => m.id),
    );
  }

  private async unique<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          'MEDICINE.CODE_EXISTS',
          'Medicine with this code already exists',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  // ── Consultations ──────────────────────────────────────────────────────

  async doctors() {
    const doctors = await this.prisma.user.findMany({
      where: { roles: { has: 'DOCTOR' }, isActive: true, deletedAt: null },
      select: {
        id: true,
        fullName: true,
        licenseNumber: true,
        doctorProfile: {
          select: {
            specialties: true,
            consultationFee: true,
            room: { select: { id: true, name: true } },
          },
        },
        workingHours: { where: { isActive: true }, select: { id: true } },
      },
      orderBy: { fullName: 'asc' },
    });
    return doctors.map(({ doctorProfile, workingHours, ...doctor }) => ({
      ...doctor,
      specialties: doctorProfile?.specialties ?? [],
      room: doctorProfile?.room ?? null,
      price: doctorProfile?.consultationFee
        ? Number(doctorProfile.consultationFee)
        : null,
      hasHours: workingHours.length > 0,
    }));
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async logActive(
    user: AuthUser,
    entityType: 'Service' | 'Medicine',
    before: { id: string; isActive: boolean },
    isActive?: boolean,
  ) {
    if (isActive === undefined || isActive === before.isActive) return;
    await this.audit.record(user, {
      action: isActive ? 'CATALOGUE_RESUME' : 'CATALOGUE_STOP',
      entityType,
      entityId: before.id,
    });
  }

  private refuseUnknown(): never {
    throw new ApiException(
      'PRICE.UNKNOWN',
      'This is not in the catalogue',
      HttpStatus.NOT_FOUND,
    );
  }
}
