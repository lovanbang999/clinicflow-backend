import type { PrismaService } from '../src/core/database/prisma/prisma.service';

/** Test patients, by the start of their code, with everything that hangs on them. */
export async function removePatients(
  prisma: PrismaService,
  codePrefix: string,
) {
  await prisma.$transaction(async (tx) => {
    // Signed records and receipts cannot be deleted otherwise. That also turns
    // off foreign keys, so everything goes by hand
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    const idsOf = (rows: { id: string }[]) => ({ in: rows.map((r) => r.id) });
    const select = { id: true } as const;
    const patientProfileId = idsOf(
      await tx.patientProfile.findMany({
        where: { patientCode: { startsWith: codePrefix } },
        select,
      }),
    );
    const mine = { patientProfileId };
    const visitId = idsOf(await tx.visit.findMany({ where: mine, select }));
    const bookingId = idsOf(await tx.booking.findMany({ where: mine, select }));

    await tx.payment.deleteMany({ where: { invoice: mine } });
    await tx.connectionJob.deleteMany({ where: { visitId } });
    await tx.connectionJob.deleteMany({
      where: { label: { startsWith: codePrefix } },
    });
    await tx.signedDocument.deleteMany({ where: { visitId } });
    await tx.qrPayment.deleteMany({ where: { visitId } });
    await tx.receiptLine.deleteMany({ where: { receipt: { visitId } } });
    await tx.receipt.deleteMany({ where: { visitId } });
    await tx.chargeItem.deleteMany({ where: { visitId } });
    await tx.invoiceItem.deleteMany({ where: { invoice: mine } });
    await tx.prescriptionItem.deleteMany({ where: { prescription: mine } });
    await tx.prescription.deleteMany({ where: mine });
    await tx.invoice.deleteMany({ where: mine });
    await tx.visitServiceOrder.deleteMany({ where: mine });
    await tx.medicalRecordSnapshot.deleteMany({
      where: { medicalRecord: mine },
    });
    await tx.medicalRecordAddendum.deleteMany({
      where: { medicalRecord: mine },
    });
    await tx.medicalRecord.deleteMany({ where: mine });
    await tx.visitEvent.deleteMany({ where: { visitId } });
    await tx.visitDoctor.deleteMany({ where: { visitId } });
    await tx.visit.deleteMany({ where: mine });
    await tx.bookingQueue.deleteMany({ where: { bookingId } });
    await tx.bookingStatusHistory.deleteMany({ where: { bookingId } });
    await tx.booking.deleteMany({ where: mine });
    await tx.patientAllergy.deleteMany({ where: mine });
    await tx.patientProfile.deleteMany({ where: { id: patientProfileId } });
  });
}
