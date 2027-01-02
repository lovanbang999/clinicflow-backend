import { Inject, Injectable } from '@nestjs/common';
import { ConnectionJob } from '@prisma/client';
import {
  checkPdf,
  preparePdf,
  putSignature,
} from 'src/common/crypto/pdf-signature';
import { DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { RefusedError } from 'src/core/connections/connection-errors';
import { I_SIGNATURE_PROVIDER } from 'src/core/connections/providers';
import type {
  SentBack,
  SignatureProvider,
} from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { signablePdf } from 'src/modules/visits/record-pdf';
import {
  documentHtml,
  PrintedVisit,
  Signer,
} from 'src/modules/visits/record-print';
import type { JobHandler } from './connection-worker';

type SealedPatient = Omit<PrintedVisit['patientProfile'], 'dateOfBirth'> & {
  dateOfBirth: string | null;
};

const DOCUMENT_OF = {
  SIGN_RECORD: 'RECORD',
  SIGN_PRESCRIPTION: 'PRESCRIPTION',
  SIGN_ADDENDUM: 'ADDENDUM',
} as const;
type SignedKind = (typeof DOCUMENT_OF)[keyof typeof DOCUMENT_OF];

/**
 * Makes the PDF of a signed record, prescription or addendum and puts the electronic
 * signature of the doctor into it. In Vietnamese: this is the document the law
 * asks for, the other languages are translations.
 */
@Injectable()
export class SignatureHandler implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly settings: AdminSettingsService,
    @Inject(I_SIGNATURE_PROVIDER)
    private readonly provider: SignatureProvider | null,
  ) {}

  get isConnected() {
    return !!this.provider;
  }

  async handle({
    kind: job,
    refId,
    visitId,
  }: ConnectionJob): Promise<SentBack> {
    const kind = DOCUMENT_OF[job as keyof typeof DOCUMENT_OF];
    const done = await this.prisma.signedDocument.findUnique({
      where: { kind_refId: { kind, refId } },
      select: { id: true },
    });
    if (done) return { externalRef: done.id };

    const { visit, seal } = await this.asSigned(visitId!, kind, refId);
    const record = visit.medicalRecord!;
    const versions = [record.prescription, ...record.allPrescriptions];
    const addendum = record.addenda.find(({ id }) => id === refId);
    const { signedById, signedAt } = {
      RECORD: record,
      PRESCRIPTION: versions.find((p) => p?.id === refId)!,
      ADDENDUM: addendum!,
    }[kind];
    const doctors = await this.prisma.user.findMany({
      where: { id: signedById! },
      select: { id: true, fullName: true, licenseNumber: true },
    });
    const [{ fullName }] = doctors;
    const clinic = await this.settings.getPrintedClinicProfile();
    const html = documentHtml(
      {
        kind,
        visit,
        record,
        clinic,
        signers: new Map<string, Signer>(doctors.map((d) => [d.id, d])),
        prescriptionId: kind === 'PRESCRIPTION' ? refId : undefined,
        addendumId: addendum?.id,
      },
      DEFAULT_LOCALE,
    );
    const title = translate(DEFAULT_LOCALE, `document.titles.${kind}`);
    const prepared = preparePdf(
      await signablePdf(html, {
        title: `${title} ${visit.code}`,
        signer: { name: fullName, reason: title },
        signedAt: signedAt!,
        remarks: [
          ...(kind === 'PRESCRIPTION'
            ? []
            : [translate(DEFAULT_LOCALE, 'signedPdf.seal', { hash: seal })]),
          ...(addendum
            ? [
                translate(DEFAULT_LOCALE, 'signedPdf.addendumSeal', {
                  hash: addendum.hash,
                }),
              ]
            : []),
          ...(this.provider!.isReal
            ? []
            : [translate(DEFAULT_LOCALE, 'signedPdf.simulated')]),
        ],
        footer: (page, total) =>
          translate(DEFAULT_LOCALE, 'signedPdf.page', { page, total }),
      }),
    );
    const content = putSignature(
      prepared,
      await this.provider!.sign(
        {
          id: signedById!,
          name: fullName,
          organization: clinic.name ?? '',
        },
        prepared.digest,
      ),
    );
    // Not kept before it is known to be right: it can never be changed
    const checked = checkPdf(content);
    if (!checked?.isIntact || !checked.stampedAt) {
      throw new RefusedError('BAD_SIGNATURE');
    }
    const { id } = await this.prisma.signedDocument.upsert({
      where: { kind_refId: { kind, refId } },
      update: {},
      create: {
        kind,
        refId,
        visitId: visitId!,
        content: new Uint8Array(content),
        signerId: signedById!,
        signerName: checked.signerName,
        certificate: checked.certificate,
        signedAt: checked.stampedAt,
      },
      select: { id: true },
    });
    return { externalRef: id };
  }

  /** The visit as it was at that moment, even when this runs a day later. */
  private async asSigned(
    visitId: string,
    kind: SignedKind,
    refId: string,
  ): Promise<{ visit: PrintedVisit; seal: string }> {
    const visit = (await this.reader.detail(visitId))!;
    const record = visit.medicalRecord!;
    const snapshot = await this.prisma.medicalRecordSnapshot.findUniqueOrThrow({
      where: { medicalRecordId: record.id },
    });
    const { patient } = snapshot.content as unknown as {
      patient: SealedPatient;
    };
    const versions = [record.prescription, ...record.allPrescriptions].filter(
      (p) => !!p,
    );
    const signed = versions.find((p) => p.id === refId);
    // Neither additions nor a newer prescription existed yet
    const older = signed
      ? versions.filter((p) => p.signedAt! < signed.signedAt!)
      : [];
    return {
      seal: snapshot.hash,
      visit: {
        ...visit,
        patientProfile: {
          ...visit.patientProfile,
          ...patient,
          dateOfBirth: patient.dateOfBirth
            ? new Date(patient.dateOfBirth)
            : null,
        },
        medicalRecord: {
          ...record,
          addenda: record.addenda.filter(({ id }) => id === refId),
          ...(kind === 'PRESCRIPTION' && {
            prescription: signed ?? null,
            allPrescriptions: older,
          }),
        },
      },
    };
  }
}
