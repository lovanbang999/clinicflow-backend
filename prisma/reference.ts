import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { createPgAdapter } from '../src/core/database/prisma/pg-adapter';

/**
 * What the staff screens need to know: ranges of the tests, which
 * services are procedures or use radiation, medicines that do not go together
 * and notifiable diseases. The seed calls addReference(); `yarn db:reference`
 * adds it to a database that already holds the demo data. It only adds: what
 * somebody changed since stays as it is.
 *
 * Sample values for a side project. A real clinic has its own ranges checked by
 * its laboratory, and its own list of interactions by its pharmacist.
 */
type Range = [
  code: string,
  name: string,
  nameEn: string,
  unit: string,
  low: number | null,
  high: number | null,
  criticalLow?: number | null,
  criticalHigh?: number | null,
];

interface TestFacts {
  flags?: Prisma.ServiceUpdateManyMutationInput;
  ranges?: Range[];
}

const SAMPLE = { needsSample: true };

const TESTS: Record<string, TestFacts> = {
  'Tổng phân tích tế bào máu (CBC)': {
    flags: SAMPLE,
    ranges: [
      ['WBC', 'Bạch cầu', 'White blood cells', 'G/L', 4, 10, 2, 30],
      ['HGB', 'Huyết sắc tố', 'Haemoglobin', 'g/L', 120, 170, 70, 200],
      ['PLT', 'Tiểu cầu', 'Platelets', 'G/L', 150, 400, 50, 1000],
    ],
  },
  'Đường huyết đói (FBS)': {
    flags: { ...SAMPLE, fastingHours: 8 },
    ranges: [['GLU', 'Glucose', 'Glucose', 'mmol/L', 3.9, 6.4, 2.8, 25]],
  },
  'Chức năng gan (AST, ALT, GGT)': {
    flags: SAMPLE,
    ranges: [
      ['AST', 'AST', 'AST', 'U/L', 0, 40, null, 1000],
      ['ALT', 'ALT', 'ALT', 'U/L', 0, 41, null, 1000],
      ['GGT', 'GGT', 'GGT', 'U/L', 0, 60],
    ],
  },
  'Chức năng thận (Ure, Creatinin)': {
    flags: SAMPLE,
    ranges: [
      ['URE', 'Ure', 'Urea', 'mmol/L', 2.5, 7.5, null, 35],
      ['CRE', 'Creatinin', 'Creatinine', 'µmol/L', 53, 106, null, 650],
    ],
  },
  'Tổng phân tích nước tiểu (10 chỉ số)': { flags: SAMPLE },
  'Siêu âm ổ bụng tổng quát': { flags: { fastingHours: 6 } },
  'X-quang ngực thẳng': { flags: { radiation: true } },
  'Chụp CT-Scanner đầu': { flags: { radiation: true } },
  'Đo loãng xương (DEXA)': { flags: { radiation: true } },
  'Nội soi dạ dày (không gây mê)': { flags: { fastingHours: 8 } },
};

const PROCEDURE_CATEGORY = 'Thủ thuật';

/** Services the clinic did not have in its price list before. */
const PROCEDURES: (Pick<
  Prisma.ServiceCreateInput,
  'name' | 'invasive' | 'usesMedicine' | 'observeMinutes'
> & { nameEn: string; price: number })[] = [
  {
    name: 'Tiêm bắp',
    nameEn: 'Injection into a muscle',
    price: 50000,
    invasive: true,
    usesMedicine: true,
    observeMinutes: 30,
  },
  {
    name: 'Tiêm tĩnh mạch',
    nameEn: 'Injection into a vein',
    price: 70000,
    invasive: true,
    usesMedicine: true,
    observeMinutes: 30,
  },
  {
    name: 'Khí dung',
    nameEn: 'Nebuliser treatment',
    price: 80000,
    usesMedicine: true,
    observeMinutes: 15,
  },
  {
    name: 'Khâu vết thương nhỏ',
    nameEn: 'Stitching a small wound',
    price: 300000,
    invasive: true,
  },
  { name: 'Thay băng', nameEn: 'Changing a dressing', price: 80000 },
  { name: 'Cắt chỉ', nameEn: 'Removing stitches', price: 80000 },
];

/** Substances in English spelling, as in the catalogue. The effect is a code. */
const INTERACTIONS: Prisma.DrugInteractionCreateManyInput[] = [
  ['Clarithromycin', 'Simvastatin', 'BLOCK', 'RHABDOMYOLYSIS'],
  ['Clarithromycin', 'Atorvastatin', 'WARN', 'RHABDOMYOLYSIS'],
  ['Clarithromycin', 'Domperidone', 'BLOCK', 'QT'],
  ['Warfarin', 'Ibuprofen', 'BLOCK', 'BLEEDING'],
  ['Warfarin', 'Aspirin', 'BLOCK', 'BLEEDING'],
  ['Clopidogrel', 'Omeprazole', 'WARN', 'LESS_EFFECT'],
  ['Ibuprofen', 'Aspirin', 'WARN', 'BLEEDING'],
  ['Ibuprofen', 'Diclofenac', 'WARN', 'BLEEDING'],
  ['Ibuprofen', 'Meloxicam', 'WARN', 'BLEEDING'],
  ['Ibuprofen', 'Losartan', 'WARN', 'KIDNEY'],
  ['Enalapril', 'Spironolactone', 'WARN', 'POTASSIUM'],
  ['Gliclazide', 'Fluconazole', 'WARN', 'HYPOGLYCEMIA'],
].map(([one, other, level, effect]) => ({
  one,
  other,
  level: level as 'WARN' | 'BLOCK',
  effect,
}));

/** Names as the ministry lists them. The screens translate by code. */
const NOTIFIABLE: [code: string, name: string][] = [
  ['A97.9', 'Sốt xuất huyết Dengue'],
  ['B08.4', 'Tay chân miệng'],
  ['B05.9', 'Sởi'],
  ['B01.9', 'Thủy đậu'],
  ['B26.9', 'Quai bị'],
  ['A37.9', 'Ho gà'],
  ['J10.1', 'Cúm'],
  ['A16.2', 'Lao phổi'],
];

const DAY_MS = 86_400_000;
const inDays = (days: number) =>
  new Date(
    `${new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10)}T00:00:00Z`,
  );

export async function addReference(prisma: PrismaClient): Promise<void> {
  for (const [name, { flags = {}, ranges = [] }] of Object.entries(TESTS)) {
    const service = await prisma.service.findUnique({
      where: { name },
      include: { _count: { select: { parameters: true } } },
    });
    if (!service) continue;
    await prisma.service.updateMany({
      where: {
        id: service.id,
        needsSample: false,
        radiation: false,
        fastingHours: 0,
      },
      data: flags,
    });
    // An X-ray needs the order of a doctor
    if (flags.radiation) {
      await prisma.service.update({
        where: { id: service.id },
        data: { bookableOnline: false },
      });
    }
    if (service._count.parameters > 0) continue;
    await prisma.serviceParameter.createMany({
      data: ranges.map(
        ([code, label, nameEn, unit, low, high, cLow, cHigh], sortOrder) => ({
          serviceId: service.id,
          code,
          name: label,
          nameEn,
          unit,
          low,
          high,
          criticalLow: cLow,
          criticalHigh: cHigh,
          sortOrder,
        }),
      ),
    });
  }

  const category =
    (await prisma.category.findFirst({
      where: { code: 'PROCEDURE' },
    })) ??
    (await prisma.category.create({
      data: {
        code: 'PROCEDURE',
        name: PROCEDURE_CATEGORY,
        type: 'LAB',
        translations: { create: { locale: 'en', name: 'Procedures' } },
      },
    }));
  for (const { nameEn, ...procedure } of PROCEDURES) {
    await prisma.service.upsert({
      where: { name: procedure.name },
      create: {
        ...procedure,
        isProcedure: true,
        durationMinutes: 15,
        performerType: 'DOCTOR',
        tags: [],
        category: { connect: { id: category.id } },
        translations: {
          create: { locale: 'en', name: nameEn, description: '' },
        },
      },
      update: {},
    });
  }

  await signSampleLimits(prisma);

  await prisma.drugInteraction.createMany({
    data: INTERACTIONS,
    skipDuplicates: true,
  });
  await prisma.notifiableDisease.createMany({
    data: NOTIFIABLE.map(([code, name]) => ({ code, name })),
    skipDuplicates: true,
  });
}

/**
 * Limits raise an alarm only after the clinical lead signed them. The sample
 * ones are signed by the lead of the demo clinic, except where somebody changed
 * a number: those wait for a real decision.
 */
async function signSampleLimits(prisma: PrismaClient): Promise<void> {
  const lead = await prisma.user.findFirst({
    where: { roles: { has: 'CLINICAL_LEAD' }, isActive: true },
    select: { id: true },
  });
  if (!lead) return;
  const samples = new Map(
    Object.values(TESTS)
      .flatMap((test) => test.ranges ?? [])
      .map(([code, , , , , , low, high]) => [code, [low, high]] as const),
  );
  const waiting = await prisma.serviceParameter.findMany({
    where: { criticalSignedAt: null },
  });
  const same = (a: Prisma.Decimal | null, b?: number | null) =>
    (a === null ? null : Number(a)) === (b ?? null);
  const unchanged = waiting.filter((p) => {
    const sample = samples.get(p.code);
    return (
      sample &&
      same(p.criticalLow, sample[0]) &&
      same(p.criticalHigh, sample[1])
    );
  });
  if (unchanged.length === 0) return;
  const signedAt = new Date();
  await prisma.$transaction([
    prisma.serviceParameter.updateMany({
      where: { id: { in: unchanged.map((p) => p.id) } },
      data: { criticalSignedAt: signedAt, criticalSignedById: lead.id },
    }),
    prisma.signOff.create({
      data: {
        subject: 'CRITICAL_LIMITS',
        signedById: lead.id,
        signedAt,
        content: unchanged.map((p) => ({
          code: p.code,
          low: p.criticalLow && Number(p.criticalLow),
          high: p.criticalHigh && Number(p.criticalHigh),
        })),
      },
    }),
  ]);
}

/**
 * Demo stock with dates: one batch for next year and a small one that runs out
 * soon, so the pharmacy can see which goes first. The seed only.
 */
export async function addBatches(prisma: PrismaClient): Promise<void> {
  const medicines = await prisma.medicine.findMany({
    where: { stockQuantity: { gt: 0 } },
    select: { id: true },
    orderBy: { code: 'asc' },
    take: 60,
  });
  for (const [i, { id }] of medicines.entries()) {
    await prisma.medicineBatch.updateMany({
      where: { medicineId: id, lot: 'OPENING' },
      data: {
        lot: `A${String(i + 1).padStart(4, '0')}`,
        expiry: inDays(420 + i),
      },
    });
    if (i % 3 !== 0) continue;
    const soon = await prisma.medicineBatch.create({
      data: {
        medicineId: id,
        lot: `S${String(i + 1).padStart(4, '0')}`,
        expiry: inDays(35 + i),
        quantity: 40,
      },
    });
    await prisma.stockMovement.create({
      data: { batchId: soon.id, kind: 'RECEIVED', quantity: 40 },
    });
  }
}

if (require.main === module) {
  const prisma = new PrismaClient({ adapter: createPgAdapter() });
  addReference(prisma)
    .then(() => console.log('Reference data added'))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
