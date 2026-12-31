import { HttpStatus, Injectable } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import type { AuthUser } from 'src/common/types/express';
import { providerOf } from 'src/config/connections.config';
import { jobRow } from 'src/core/connections/connection-jobs';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { needsExplaining } from 'src/core/patients/result-rules';
import { toPlainJson } from 'src/core/visits/record-seal';
import { VisitReader } from 'src/core/visits/visit-reader';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { SealedContent, toFhir } from './record-fhir';
import {
  DocumentKind,
  documentHtml,
  PrintedVisit,
  Signer,
} from './record-print';

const LOG_SIZE = 200;

export interface DocumentRequest {
  kind: DocumentKind;
  prescriptionId?: string;
  purpose?: 'VIEW' | 'PRINT';
}

/** A record on paper, as a file, and who has looked at it. Every copy is logged. */
@Injectable()
export class RecordDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly access: PatientAccessService,
    private readonly settings: AdminSettingsService,
  ) {}

  async html(
    visitId: string,
    { kind, prescriptionId, purpose = 'PRINT' }: DocumentRequest,
    user: AuthUser,
  ): Promise<string> {
    const { visit, record } = await this.read(
      visitId,
      `RECORD_${purpose}`,
      user,
    );
    const isPatient = user.accountType === AccountType.PATIENT;
    if (
      isPatient &&
      kind !== 'PRESCRIPTION' &&
      visit.orders.some(needsExplaining)
    ) {
      throw new ApiException(
        'EMR.EXPLAIN_FIRST',
        'A doctor has to explain a result first',
        HttpStatus.CONFLICT,
      );
    }
    if (kind === 'TRANSFER' && !record.transferLetter) this.refuseMissing();
    if (prescriptionId) {
      const versions = [record.prescription, ...record.allPrescriptions];
      if (!versions.some((p) => p?.id === prescriptionId)) this.refuseMissing();
    }
    const ids = [
      record.signedById,
      record.prescription?.signedById,
      ...record.allPrescriptions.map((p) => p.signedById),
      ...record.addenda.map((a) => a.signedById),
    ].filter((id) => !!id) as string[];
    const doctors = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        fullName: true,
        licenseNumber: true,
      },
    });
    const signers = new Map<string, Signer>(
      doctors.map((d) => [
        d.id,
        {
          fullName: d.fullName,
          licenseNumber: d.licenseNumber,
        },
      ]),
    );
    return documentHtml(
      {
        kind,
        visit: await this.withSealedAllergies(visit),
        record,
        signers,
        prescriptionId,
        clinic: await this.settings.getPrintedClinicProfile(),
      },
      currentLocale(),
    );
  }

  /** What was signed, with its seal: anybody can check that nothing changed. */
  async export(visitId: string, user: AuthUser) {
    const { visit, record } = await this.read(visitId, 'RECORD_EXPORT', user);
    if (!record.signedAt) this.refuseUnsigned();
    const snapshot = await this.prisma.medicalRecordSnapshot.findUniqueOrThrow({
      where: { medicalRecordId: record.id },
    });
    return {
      form: '15/BV-01',
      clinic: await this.settings.getPrintedClinicProfile(),
      visitCode: visit.code,
      signedAt: snapshot.signedAt,
      seal: { algorithm: 'SHA-256', value: snapshot.hash },
      record: snapshot.content,
      addenda: toPlainJson(record.addenda),
    };
  }

  /** The same as a FHIR R4 document, for a system of another clinic. */
  async fhir(visitId: string, user: AuthUser) {
    const { visit, record } = await this.read(visitId, 'RECORD_EXPORT', user);
    const snapshot = await this.prisma.medicalRecordSnapshot.findUnique({
      where: { medicalRecordId: record.id },
    });
    if (!snapshot) this.refuseUnsigned();
    const [clinic, signer] = await Promise.all([
      this.settings.getPrintedClinicProfile(),
      this.prisma.user.findUniqueOrThrow({
        where: { id: snapshot.signedById },
        select: { id: true, fullName: true, licenseNumber: true },
      }),
    ]);
    return {
      name: `${visit.code}.fhir.json`,
      bundle: toFhir({
        content: snapshot.content as unknown as SealedContent,
        hash: snapshot.hash,
        signer,
        clinic: {
          name: clinic.name ?? '',
          address: clinic.address ?? '',
          phone: clinic.phone ?? '',
          license: clinic.licenseNumber ?? '',
        },
      }),
    };
  }

  /** The signed files of this visit, and what is still on its way outside. */
  async connections(visitId: string, user: AuthUser) {
    await this.read(visitId, 'RECORD_VIEW', user);
    const [documents, jobs] = await Promise.all([
      this.prisma.signedDocument.findMany({
        where: { visitId },
        select: {
          id: true,
          kind: true,
          refId: true,
          signerName: true,
          signedAt: true,
        },
        orderBy: { signedAt: 'asc' },
      }),
      this.prisma.connectionJob.findMany({
        where: {
          visitId,
          kind: {
            in: [
              'SIGN_RECORD',
              'SIGN_PRESCRIPTION',
              'SIGN_ADDENDUM',
              'SEND_PRESCRIPTION',
            ],
          },
        },
        select: jobRow,
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const modeOf = (connection: 'SIGNATURE' | 'PRESCRIPTION') => {
      const provider = providerOf(connection);
      if (provider === 'none') return 'NONE';
      return provider === 'simulator' ? 'SIMULATED' : 'REAL';
    };
    return {
      documents,
      jobs,
      signature: modeOf('SIGNATURE'),
      prescription: modeOf('PRESCRIPTION'),
    };
  }

  async signedDocument(visitId: string, id: string, user: AuthUser) {
    const { visit } = await this.read(visitId, 'RECORD_EXPORT', user);
    const document = await this.prisma.signedDocument.findFirst({
      where: { id, visitId },
    });
    if (!document) this.refuseMissing();
    return {
      name: `${visit.code}-${document.kind.toLowerCase()}.pdf`,
      content: Buffer.from(document.content),
    };
  }

  /** Who opened, printed or changed the record of this visit. */
  async log(visitId: string, user: AuthUser) {
    const { visit, record } = await this.read(visitId, 'RECORD_VIEW', user);
    const entries = await this.prisma.auditLog.findMany({
      where: {
        patientProfileId: visit.patientProfileId,
        entityId: { in: [visitId, record.id, visit.booking?.id ?? visitId] },
      },
      select: {
        id: true,
        action: true,
        createdAt: true,
        actor: { select: { fullName: true, roles: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: LOG_SIZE,
    });
    return entries;
  }

  private async read(
    visitId: string,
    action: 'RECORD_VIEW' | 'RECORD_PRINT' | 'RECORD_EXPORT',
    user: AuthUser,
  ) {
    const found = await this.reader.detail(visitId);
    if (!found) this.refuseMissing();
    const visit = await this.access.read(
      user,
      found.patientProfileId,
      ['emr.read', 'care.self'],
      { action, entityType: 'Visit', entityId: visitId },
      found,
    );
    const record = visit.medicalRecord;
    if (!record) this.refuseMissing();
    // Patients see their record once the doctor has signed it
    if (!record.signedAt && !user.permissions.includes('emr.read')) {
      this.refuseMissing();
    }
    return { visit, record };
  }

  /**
   * A signed record keeps the allergies the doctor knew of, as the signed file
   * does. The other details of the patient may be completed later.
   */
  private async withSealedAllergies<T extends PrintedVisit>(
    visit: T,
  ): Promise<T> {
    const snapshot = await this.prisma.medicalRecordSnapshot.findUnique({
      where: { medicalRecordId: visit.medicalRecord!.id },
      select: { content: true },
    });
    if (!snapshot) return visit;
    const { patient } = snapshot.content as unknown as SealedContent;
    return {
      ...visit,
      patientProfile: {
        ...visit.patientProfile,
        allergyStatus: patient.allergyStatus,
        allergyList: patient.allergyList,
      },
    };
  }

  private refuseUnsigned(): never {
    throw new ApiException(
      'EMR.NOT_SIGNED',
      'The record is not signed yet',
      HttpStatus.CONFLICT,
    );
  }

  private refuseMissing(): never {
    throw new ApiException(
      'EMR.NOT_FOUND',
      'There is no such document',
      HttpStatus.NOT_FOUND,
    );
  }
}
