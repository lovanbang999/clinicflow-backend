import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { currentLocale } from 'src/common/i18n/locale';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  Permission,
  hasPermission,
  permissionsBesidesDoctor,
} from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import {
  I_CATALOG_REPOSITORY,
  ICatalogRepository,
} from 'src/core/database/interfaces/catalog.repository.interface';
import { VisitDesk } from 'src/core/visits/visit-desk';
import { VisitEvent } from 'src/core/visits/visit-flow';
import { NOT_PRESENT } from 'src/core/visits/visit-legacy';
import { VisitOrders, toOrderInput } from 'src/core/visits/visit-orders';
import { VisitReader } from 'src/core/visits/visit-reader';
import { VisitRecords } from 'src/core/visits/visit-records';
import { MoveDetails, VisitStore } from 'src/core/visits/visit-store';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import {
  AddendumDto,
  ChargeDto,
  DiscountDto,
  DiscountRequestDto,
  MedicineQuestionDto,
  MedicineStepDto,
  OpenVisitDto,
  OrderDto,
  PriorityDto,
  QueueQueryDto,
  ReceiptDto,
  ReferralDto,
  ReplacePrescriptionDto,
  SaveAllergiesDto,
  SaveRecordDto,
  VitalsDto,
} from './dto/visit.dto';
import { receiptHtml } from './receipt-print';
import { VisitNoticesService } from './visit-notices.service';
import type { CreatePrescriptionDto } from 'src/modules/medical-records/dto/create-prescription.dto';

type People = NonNullable<Awaited<ReturnType<VisitReader['people']>>>;

/** Which permissions let somebody open a visit at all. redact() does the rest. */
const READERS: Permission[] = [
  'appointment.read',
  'emr.read',
  'invoice.read',
  'prescription.dispense',
];

/** Who may do what in a visit. What is possible when is up to visit-flow.ts. */
@Injectable()
export class VisitsService {
  constructor(
    private readonly store: VisitStore,
    private readonly desk: VisitDesk,
    private readonly orders: VisitOrders,
    private readonly records: VisitRecords,
    private readonly reader: VisitReader,
    private readonly access: PatientAccessService,
    private readonly notices: VisitNoticesService,
    private readonly settings: AdminSettingsService,
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalog: ICatalogRepository,
  ) {}

  flowConfig() {
    return this.store.config();
  }

  waiting(user: AuthUser, { doctorId, date }: QueueQueryDto) {
    const seesAll = permissionsBesidesDoctor(user).includes('queue.read');
    const day = date
      ? new Date(`${date.slice(0, 10)}T00:00:00.000Z`)
      : getClinicTodayUtc();
    return this.reader.waiting(day, seesAll ? doctorId : user.id);
  }

  async detail(visitId: string, user: AuthUser) {
    const visit = await this.reader.detail(visitId);
    if (!visit) this.refuseMissing();
    return this.access.read(
      user,
      visit.patientProfileId,
      READERS,
      { action: 'RECORD_VIEW', entityType: 'Visit', entityId: visitId },
      visit,
    );
  }

  // ── At the desk ────────────────────────────────────────────────────────

  async open(dto: OpenVisitDto, user: AuthUser) {
    const { serviceIds = [], ...visit } = dto;
    const services = await this.orderInputs(
      serviceIds.map((serviceId) => ({ serviceId })),
    );
    const id = await this.desk.walkIn({ ...visit, services }, user.id);
    return this.done(id, user);
  }

  async setPriority(id: string, dto: PriorityDto, user: AuthUser) {
    await this.takingPart(id, user, 'visit.checkin', 'vitals.write');
    await this.desk.setPriority(id, dto, user.id);
    return this.done(id, user);
  }

  async changeDoctor(id: string, doctorId: string, user: AuthUser) {
    const before = await this.people(id);
    await this.desk.changeDoctor(id, doctorId, user.id);
    return this.done(id, user, before);
  }

  async missedCall(id: string, user: AuthUser) {
    await this.takingPart(id, user, 'queue.manage');
    return this.move(id, { type: 'MISSED_CALL' }, user);
  }

  async leave(id: string, reason: string, user: AuthUser) {
    await this.takingPart(id, user, 'visit.checkin');
    return this.move(id, { type: 'LEAVE' }, user, {
      endReason: reason === NOT_PRESENT ? NOT_PRESENT : reason.trim(),
    });
  }

  // ── Examination ────────────────────────────────────────────────────────

  async saveVitals(id: string, dto: VitalsDto, user: AuthUser) {
    const visit = await this.takingPart(id, user, 'vitals.write');
    await this.logEdit(visit, user);
    const { confirmed = false, ...vitals } = dto;
    await this.records.saveVitals(id, vitals, user.id, confirmed);
    return this.done(id, user);
  }

  async take(id: string, early: boolean, user: AuthUser) {
    await this.takingPart(id, user);
    await this.store.transaction((tx) =>
      this.store.take(tx, id, user.id, early),
    );
    return this.done(id, user);
  }

  pause(id: string, user: AuthUser) {
    return this.move(id, { type: 'PAUSE', doctorId: user.id }, user);
  }

  async saveRecord(id: string, dto: SaveRecordDto, user: AuthUser) {
    await this.inCharge(id, user);
    await this.records.saveRecord(id, user.id, {
      ...dto,
      transferLetter: dto.transferLetter && { ...dto.transferLetter },
    });
    return this.done(id, user);
  }

  async order(id: string, items: OrderDto[], user: AuthUser) {
    await this.logEdit(await this.takingPart(id, user), user);
    const inputs = await this.orderInputs(items);
    await this.store.transaction((tx) =>
      this.store.order(tx, id, user.id, inputs),
    );
    return this.done(id, user);
  }

  async declineOrder(orderId: string, reason: string, user: AuthUser) {
    const id = await this.visitOfOrder(orderId);
    await this.takingPart(id, user, 'visit.checkin', 'payment.collect');
    await this.orders.decline(orderId, reason, user.id);
    return this.done(id, user);
  }

  /** A result that came after the visit: the doctor has read it. */
  async seeResult(orderId: string, user: AuthUser) {
    const id = await this.visitOfOrder(orderId);
    await this.takingPart(id, user);
    return this.move(
      id,
      { type: 'SEE_RESULT', orderId, doctorId: user.id },
      user,
    );
  }

  // ── Several doctors ────────────────────────────────────────────────────

  async refer(id: string, dto: ReferralDto, user: AuthUser) {
    const visit = await this.takingPart(id, user, 'visit.checkin');
    const isDoctor = visit.doctors.some((d) => d.doctorId === user.id);
    await this.desk.refer(id, user.id, !isDoctor, dto);
    return this.done(id, user, visit);
  }

  async withdrawReferral(id: string, doctorId: string, user: AuthUser) {
    await this.takingPart(id, user, 'visit.checkin');
    return this.move(id, { type: 'UNREFER', doctorId }, user);
  }

  /** Kept while the invited doctor writes, or sends the patient for a test. */
  async savePart(id: string, notes: string, user: AuthUser) {
    await this.logEdit(await this.takingPart(id, user), user);
    await this.store.transaction((tx) =>
      this.records.savePartNotes(tx, id, user.id, notes),
    );
    return this.done(id, user);
  }

  async finishPart(id: string, notes: string, user: AuthUser) {
    await this.logEdit(await this.takingPart(id, user), user);
    await this.store.transaction(async (tx) => {
      await this.records.savePartNotes(tx, id, user.id, notes);
      await this.store.move(
        tx,
        id,
        { type: 'FINISH_PART', doctorId: user.id },
        user.id,
      );
    });
    return this.done(id, user);
  }

  // ── Conclusion ─────────────────────────────────────────────────────────

  async savePrescription(
    id: string,
    dto: CreatePrescriptionDto,
    user: AuthUser,
  ) {
    await this.inCharge(id, user);
    await this.records.savePrescription(id, user.id, dto);
    return this.done(id, user);
  }

  async replacePrescription(
    id: string,
    { reason, ...input }: ReplacePrescriptionDto,
    user: AuthUser,
  ) {
    await this.inCharge(id, user);
    await this.records.replacePrescription(id, user.id, reason, input);
    await this.notices.signed(id);
    return this.done(id, user);
  }

  async missing(id: string, user: AuthUser) {
    await this.inCharge(id, user);
    return this.records.missing(id);
  }

  async sign(id: string, emergencyTransfer: boolean, user: AuthUser) {
    await this.inCharge(id, user);
    await this.records.sign(id, user.id, emergencyTransfer);
    await this.notices.signed(id);
    return this.done(id, user);
  }

  async addAddendum(id: string, dto: AddendumDto, user: AuthUser) {
    await this.inCharge(id, user);
    await this.records.addAddendum(id, user.id, dto);
    return this.done(id, user);
  }

  // ── Medicine and money ─────────────────────────────────────────────────

  async medicine(
    id: string,
    { status, identityChecked }: MedicineStepDto,
    user: AuthUser,
  ) {
    if (status === 'DISPENSED') {
      if (!identityChecked) {
        throw new ApiException(
          'PRESCRIPTION.IDENTITY_FIRST',
          'Compare the name and date of birth first',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      await this.records.dispense(id, user.id);
      return this.done(id, user);
    }
    const type = status === 'READY' ? 'MEDICINE_READY' : 'BOUGHT_ELSEWHERE';
    return this.move(id, { type }, user);
  }

  async addCharge(id: string, dto: ChargeDto, user: AuthUser) {
    await this.desk.addCharge(
      id,
      { ...dto, quantity: dto.quantity ?? 1 },
      user.id,
    );
    return this.done(id, user);
  }

  dropCharge(id: string, chargeId: string, user: AuthUser) {
    return this.move(id, { type: 'DROP_CHARGE', chargeId }, user);
  }

  async discount(
    id: string,
    chargeId: string,
    { percent, reason }: DiscountDto,
    user: AuthUser,
  ) {
    const limit = hasPermission(user, 'discount.approve')
      ? 100
      : (await this.store.config()).cashierMaxDiscount;
    await this.store.transaction((tx) =>
      this.store.move(
        tx,
        id,
        { type: 'DISCOUNT', chargeId, percent, reason, limit },
        user.id,
      ),
    );
    // The owner approves without seeing the visit
    return { id, chargeId, percent };
  }

  async discountAll(id: string, dto: DiscountDto, user: AuthUser) {
    const { cashierMaxDiscount } = await this.store.config();
    await this.desk.discountAll(
      id,
      { ...dto, limit: cashierMaxDiscount },
      user.id,
    );
    return this.done(id, user);
  }

  async askDiscount(id: string, dto: DiscountRequestDto, user: AuthUser) {
    const request = await this.desk.askDiscount(id, dto, user.id);
    await this.notices.discountAsked(request);
    return this.done(id, user);
  }

  /** The owner sees who asks and how much, not the medical side. */
  discountRequests() {
    return this.reader.discountRequests();
  }

  async decideDiscount(
    requestId: string,
    status: 'APPROVED' | 'REFUSED',
    user: AuthUser,
  ) {
    const request = await this.desk.decideDiscount(requestId, status, user.id);
    await this.notices.discountDecided(request);
    return { id: request.id, status };
  }

  async dropDiscount(requestId: string, user: AuthUser) {
    const { visitId } = await this.desk.decideDiscount(
      requestId,
      'DROPPED',
      user.id,
    );
    return this.done(visitId, user);
  }

  // ── Pharmacy and doctor ────────────────────────────────────────────────

  async askDoctor(id: string, dto: MedicineQuestionDto, user: AuthUser) {
    const question = await this.records.askDoctor(id, dto, user.id);
    await this.notices.medicineQuestion(question);
    return this.done(id, user);
  }

  async answerPharmacy(
    id: string,
    questionId: string,
    answer: string,
    user: AuthUser,
  ) {
    await this.inCharge(id, user);
    const question = await this.records.answerPharmacy(
      id,
      questionId,
      answer,
      user.id,
    );
    await this.notices.medicineAnswered(question);
    return this.done(id, user);
  }

  async pay(id: string, dto: ReceiptDto, user: AuthUser) {
    const receiptId = await this.desk.receipt(id, 'PAY', dto, user.id);
    return { receiptId, visit: await this.done(id, user) };
  }

  async refund(id: string, dto: ReceiptDto, user: AuthUser) {
    const receiptId = await this.desk.receipt(id, 'REFUND', dto, user.id);
    return { receiptId, visit: await this.done(id, user) };
  }

  closeWithDebt(id: string, user: AuthUser) {
    return this.move(id, { type: 'CLOSE_WITH_DEBT' }, user);
  }

  async printReceipt(receiptId: string, user: AuthUser): Promise<string> {
    const receipt = await this.reader.receipt(receiptId);
    if (!receipt) {
      throw new ApiException(
        'BILLING.RECEIPT_NOT_FOUND',
        'Receipt not found',
        HttpStatus.NOT_FOUND,
      );
    }
    const clinic = await this.settings.getPrintedClinicProfile();
    // Counted: the second one says that it is a copy
    await this.reader.logPrint(receiptId, user.id);
    return receiptHtml(receipt, clinic, currentLocale());
  }

  // ── Allergies ──────────────────────────────────────────────────────────

  async allergies(patientProfileId: string, user: AuthUser) {
    const allergies = await this.records.allergiesOf(patientProfileId);
    return this.access.read(
      user,
      patientProfileId,
      ['allergy.read'],
      {
        action: 'RECORD_VIEW',
        entityType: 'PatientAllergy',
        entityId: patientProfileId,
      },
      allergies,
    );
  }

  async saveAllergies(
    patientProfileId: string,
    dto: SaveAllergiesDto,
    user: AuthUser,
  ) {
    await this.access.open(
      user,
      patientProfileId,
      ['vitals.write', 'patient.health.edit'],
      {
        action: 'RECORD_EDIT',
        entityType: 'PatientAllergy',
        entityId: patientProfileId,
      },
    );
    await this.records.saveAllergies(patientProfileId, dto, user.id);
    return this.records.allergiesOf(patientProfileId);
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async move(
    id: string,
    event: VisitEvent,
    user: AuthUser,
    details?: MoveDetails,
  ) {
    await this.store.transaction((tx) =>
      this.store.move(tx, id, event, user.id, details),
    );
    return this.done(id, user);
  }

  /** Tells the open waiting lists, and answers with the visit as it is now. */
  private async done(id: string, user: AuthUser, before?: People) {
    const { currentDoctorId, doctorId } = await this.people(id);
    this.notices.moved(id, [
      doctorId,
      currentDoctorId,
      ...(before ? [before.currentDoctorId] : []),
    ]);
    const visit = await this.reader.detail(id);
    const permissions = await this.access.permissionsOn(
      user,
      visit!.patientProfileId,
    );
    return this.access.redactFor(permissions, visit!);
  }

  private async people(id: string): Promise<People> {
    const visit = await this.reader.people(id);
    if (!visit) this.refuseMissing();
    return visit;
  }

  /**
   * Doctors act only in visits they take part in. `anybodyWith` lists what lets
   * other people do the same: a nurse, the desk, a technician.
   */
  private async takingPart(
    id: string,
    user: AuthUser,
    ...anybodyWith: Permission[]
  ): Promise<People> {
    const visit = await this.people(id);
    const others = permissionsBesidesDoctor(user);
    const allowed =
      anybodyWith.some((p) => others.includes(p)) ||
      visit.doctors.some((d) => d.doctorId === user.id);
    if (!allowed) {
      await this.access.refuse(user, visit.patientProfileId, {
        action: 'RECORD_EDIT',
        entityType: 'Visit',
        entityId: id,
      });
    }
    return visit;
  }

  private async inCharge(id: string, user: AuthUser): Promise<void> {
    await this.access.edit(user, await this.people(id), {
      entityType: 'Visit',
      entityId: id,
    });
  }

  private logEdit(visit: People, user: AuthUser): Promise<void> {
    return this.access.edit(
      user,
      { doctorId: user.id, patientProfileId: visit.patientProfileId },
      { entityType: 'Visit', entityId: visit.id },
    );
  }

  private async visitOfOrder(orderId: string): Promise<string> {
    const order = await this.reader.visitOfOrder(orderId);
    if (!order?.visitId) {
      throw new ApiException(
        'EMR.ORDER_NOT_FOUND',
        'Service order not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return order.visitId;
  }

  private async orderInputs(items: OrderDto[]) {
    const services = items.length
      ? await this.catalog.findActiveServicesWithDoctors(
          items.map((i) => i.serviceId),
        )
      : [];
    return items.map((item) => {
      const service = services.find((s) => s.id === item.serviceId);
      if (!service) {
        throw new ApiException(
          'SERVICE.NOT_FOUND',
          'Service not found',
          HttpStatus.NOT_FOUND,
        );
      }
      const usual = service.doctorServices[0]?.doctorProfile?.user.id;
      const performer =
        service.performerType === 'TECHNICIAN'
          ? null
          : (item.performedBy ?? usual);
      return {
        ...toOrderInput(service, performer),
        note: item.note,
        sentOutTo: item.sentOutTo,
        repeatReason: item.repeatReason,
        radiationReason: item.radiationReason,
        expectedAt: item.expectedAt ? new Date(item.expectedAt) : null,
      };
    });
  }

  private refuseMissing(): never {
    throw new ApiException(
      'VISIT.NOT_FOUND',
      'Visit not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
