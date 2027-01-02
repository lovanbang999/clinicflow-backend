import { Inject, Injectable } from '@nestjs/common';
import { ConnectionJob, Prisma } from '@prisma/client';
import { DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import {
  getClinicDateString,
  getClinicTimeString,
} from 'src/common/utils/date.util';
import { RefusedError } from 'src/core/connections/connection-errors';
import { I_PRESCRIPTION_GATEWAY } from 'src/core/connections/providers';
import type {
  NationalPrescription,
  PrescriptionGateway,
  SentBack,
} from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { howToTake } from 'src/modules/visits/record-print';
import type { JobHandler } from './connection-worker';

const prescriptionRow = {
  items: { include: { medicine: true }, orderBy: { sortOrder: 'asc' } },
  record: {
    select: {
      diagnosisCode: true,
      diagnosisName: true,
      secondaryDiagnoses: true,
      advice: true,
      followUpDate: true,
      visit: {
        select: {
          visitDate: true,
          patientProfile: {
            select: {
              fullName: true,
              dateOfBirth: true,
              gender: true,
              address: true,
              nationalId: true,
              phone: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.PrescriptionInclude;

export type SentPrescription = Prisma.PrescriptionGetPayload<{
  include: typeof prescriptionRow;
}>;

const GENDERS = { MALE: 2, FEMALE: 3, OTHER: 1 } as const;
const DAY_MS = 86_400_000;
const vietnamese = (date: string) => date.split('-').reverse().join('/');

/** The prescription in the fields of decision 808/QD-BYT, always in Vietnamese. */
export function toNationalPrescription(
  prescription: SentPrescription,
): NationalPrescription {
  const record = prescription.record!;
  const visit = record.visit!;
  const patient = visit.patientProfile;
  const others = (record.secondaryDiagnoses ?? []) as unknown as {
    code: string;
    name: string;
  }[];
  const main = {
    code: record.diagnosisCode ?? '',
    name: record.diagnosisName ?? '',
  };
  const signedAt = prescription.signedAt!;
  const { followUpDate } = record;
  const followUpDays = followUpDate
    ? Math.round((followUpDate.getTime() - visit.visitDate.getTime()) / DAY_MS)
    : 0;
  return {
    // C: ordinary medicine. The catalogue has no narcotics
    loai_don_thuoc: 'c',
    ma_don_thuoc: prescription.code!,
    ho_ten_benh_nhan: patient.fullName,
    ma_dinh_danh_cong_dan: patient.nationalId ?? undefined,
    ngay_sinh_benh_nhan: patient.dateOfBirth
      ? vietnamese(patient.dateOfBirth.toISOString().slice(0, 10))
      : '',
    can_nang: prescription.weightKg ? Number(prescription.weightKg) : undefined,
    gioi_tinh: patient.gender ? GENDERS[patient.gender] : 1,
    thong_tin_nguoi_giam_ho: prescription.accompaniedBy ?? undefined,
    dia_chi:
      patient.address ||
      translate(DEFAULT_LOCALE, 'nationalPrescription.unknownAddress'),
    chan_doan: [main, ...others].map(({ code, name }) => ({
      ma_chan_doan: code,
      ten_chan_doan: name,
      ket_luan: name,
    })),
    luu_y: prescription.notes ?? undefined,
    hinh_thuc_dieu_tri: translate(
      DEFAULT_LOCALE,
      'nationalPrescription.outpatient',
    ),
    thong_tin_don_thuoc: prescription.items.map((item) => ({
      ma_thuoc: item.medicine?.registrationNumber ?? item.medicine?.code ?? '',
      biet_duoc: item.medicine?.brandName ?? '',
      ten_thuoc: item.medicineName,
      don_vi_tinh: item.unit,
      so_luong: item.quantity,
      cach_dung: howToTake(item, DEFAULT_LOCALE),
    })),
    loi_dan: record.advice || translate(DEFAULT_LOCALE, 'document.followOrder'),
    so_dien_thoai_nguoi_kham_benh: patient.phone ?? undefined,
    ngay_tai_kham: followUpDays > 0 ? String(followUpDays) : undefined,
    ngay_gio_ke_don: `${getClinicDateString(signedAt)} ${getClinicTimeString(signedAt)}:00`,
  };
}

/** Sends a signed prescription to the national system. */
@Injectable()
export class PrescriptionHandler implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(I_PRESCRIPTION_GATEWAY)
    private readonly gateway: PrescriptionGateway | null,
  ) {}

  get isConnected() {
    return !!this.gateway;
  }

  async handle({ refId }: ConnectionJob): Promise<SentBack> {
    const prescription = await this.prisma.prescription.findUniqueOrThrow({
      where: { id: refId },
      include: prescriptionRow,
    });
    const { prescriberCode } = await this.prisma.user.findUniqueOrThrow({
      where: { id: prescription.signedById! },
      select: { prescriberCode: true },
    });
    if (!prescriberCode) throw new RefusedError('NO_PRESCRIBER_CODE');
    return this.gateway!.send(
      prescriberCode,
      toNationalPrescription(prescription),
    );
  }
}
