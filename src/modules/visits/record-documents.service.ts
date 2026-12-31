import { HttpStatus, Injectable } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import type { AuthUser } from 'src/common/types/express';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { needsExplaining } from 'src/core/patients/result-rules';
import { toPlainJson } from 'src/core/visits/record-seal';
import { VisitReader } from 'src/core/visits/visit-reader';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { DocumentKind, documentHtml, Signer } from './record-print';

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
        visit,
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
    if (!record.signedAt) {
      throw new ApiException(
        'EMR.NOT_SIGNED',
        'The record is not signed yet',
        HttpStatus.CONFLICT,
      );
    }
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

  private refuseMissing(): never {
    throw new ApiException(
      'EMR.NOT_FOUND',
      'There is no such document',
      HttpStatus.NOT_FOUND,
    );
  }
}
