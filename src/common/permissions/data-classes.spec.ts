import { Prisma, StaffRole } from '@prisma/client';
import { patientUser, staffUser } from '../testing/auth-user';
import { CLASSIFIED_FIELDS, redact } from './data-classes';

/** Tables that hold what happened to a patient or what they paid. */
const SENSITIVE_MODELS = [
  'User',
  'PatientProfile',
  'Booking',
  'BookingQueue',
  'MedicalRecord',
  'VisitServiceOrder',
  'LabOrder',
  'LabResult',
  'Prescription',
  'PrescriptionItem',
  'Invoice',
  'InvoiceItem',
  'Payment',
  'Visit',
  'VisitDoctor',
  'ChargeItem',
  'Receipt',
  'ReceiptLine',
  'PatientAllergy',
];

/**
 * Columns anybody may receive who is let into the endpoint. A new column makes
 * the test below fail: classify it in data-classes.ts, or list it here if it
 * tells nothing about health, money or how to reach the patient.
 */
const OPEN_FIELDS: Record<string, string[]> = {
  User: [
    'username',
    'accountType',
    'roles',
    'licenseNumber',
    'prescriberCode',
    'licenseIssuedAt',
    'fullName',
    'avatar',
    'locale',
    'dateOfBirth',
    'gender',
    'isActive',
    'lockReason',
    'isVerified',
    'isPasswordTemp',
    'deletedAt',
  ],
  PatientProfile: [
    'fullName',
    'locale',
    'dateOfBirth',
    'gender',
    'patientCode',
    'isGuest',
    'allergiesAskedAt',
    'dataNoticeAt',
    'phoneCheckedAt',
    'allowsReminders',
    'messageChannel',
    'allowsStatistics',
  ],
  Booking: [
    'bookingCode',
    'bookingDate',
    'startTime',
    'endTime',
    'isPreBooked',
    'estimatedTime',
    'status',
    'source',
    'priority',
    'bookedBy',
    'cancelReason',
    'cancelledBy',
    'confirmedAt',
    'checkedInAt',
    'reminderSentAt',
    'bookingMode',
    'appointment',
  ],
  BookingQueue: [
    'queueDate',
    'queuePosition',
    'estimatedWaitMinutes',
    'isPreBooked',
    'scheduledTime',
    'calledAt',
    'completedAt',
  ],
  MedicalRecord: [
    'visitStep',
    'version',
    'symptomsAt',
    'followUpDate',
    'orderedAt',
    'diagnosedAt',
    'prescribedAt',
    'isFinalized',
    'signedAt',
    'retention',
    'retainUntil',
  ],
  VisitServiceOrder: [
    'serviceName',
    'status',
    'orderedBy',
    'performedBy',
    'queueNumber',
    'paidAt',
    'startedAt',
    'completedAt',
    'groupKey',
    'suggestedOrder',
    'estimatedWaitAt',
    'performerType',
    'progress',
    'approvedAt',
    'seenAt',
    'expectedAt',
    'sentOutTo',
    'notDoneReason',
    'redoReason',
    'repeatReason',
    'sampleCode',
    'sampledAt',
    'sentOutAt',
    'carrier',
    'note', // sent as orderNote, see VisitReader
  ],
  LabOrder: [
    'testName',
    'testDescription',
    'status',
    'queueNumber',
    'orderedAt',
    'groupKey',
    'suggestedOrder',
  ],
  LabResult: ['recordedBy', 'resultDate'],
  Prescription: [
    'notes',
    'isPrinted',
    'printedAt',
    'isFulfilledInternally',
    'fulfilledAt',
    'code',
    'signedAt',
    'dispenseStatus',
    'replaceReason',
    'ageMonths',
    'accompaniedBy',
  ],
  PrescriptionItem: [
    'medicineName',
    'frequency',
    'routeCode',
    'frequencyCode',
    'timingCode',
    'durationDays',
    'quantity',
    'unit',
    'sortOrder',
    'unitPrice',
  ],
  Invoice: [
    'invoiceType',
    'invoiceNumber',
    'discountAmount',
    'vatRate',
    'vatAmount',
    'taxAmount',
    'status',
    'notes',
    'insuranceClaimed',
    'insuranceAmount',
    'patientCoPayment',
    'einvoiceCode',
    'einvoiceStatus',
    'einvoiceUrl',
    'einvoiceIssuedAt',
    'issuedAt',
    'paidAt',
  ],
  InvoiceItem: ['itemName', 'unitPrice', 'quantity', 'totalPrice', 'sortOrder'],
  Payment: [
    'paymentMethod',
    'transactionRef',
    'confirmedBy',
    'notes',
    'paidAt',
  ],
  Visit: [
    'code',
    'visitDate',
    'status',
    'station',
    'stationSince',
    'urgent',
    'priorityReason',
    'pausedAt',
    'missedCalls',
    'directService',
    'arrivedAt',
    'seenAt',
    'signedAt',
    'endedAt',
    'endReason',
    'version',
  ],
  // `question` and `notes` are sent as referralQuestion and opinion
  VisitDoctor: ['role', 'status', 'seen', 'question', 'notes', 'signedAt'],
  // Only ever sent inside `charges`, `receipts` and `allergyList`
  ChargeItem: ['kind', 'name', 'quantity', 'amount', 'status', 'refundDue'],
  Receipt: [
    'idempotencyKey',
    'number',
    'kind',
    'method',
    'amount',
    'transactionRef',
    'note',
  ],
  ReceiptLine: ['name', 'quantity', 'amount'],
  PatientAllergy: [
    'substance',
    'reaction',
    'source',
    'needsConfirming',
    'confirmedAt',
  ],
};

describe('data classes', () => {
  it.each(SENSITIVE_MODELS)('knows what every column of %s holds', (name) => {
    const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name)!;
    const unclassified = model.fields
      .filter((field) => field.kind !== 'object')
      .map((field) => field.name)
      .filter(
        (field) =>
          !CLASSIFIED_FIELDS.has(field) &&
          !/^(id|createdAt|updatedAt|\w+Id)$/.test(field),
      );
    expect(unclassified.sort()).toEqual([...OPEN_FIELDS[name]].sort());
  });

  describe('redact', () => {
    const visit = {
      id: 'b-1',
      password: 'hash',
      doctor: { fullName: 'BS. An', phone: '0901' },
      patientProfile: {
        fullName: 'Khang',
        patientCode: 'P-1',
        phone: '0988',
        allergies: 'Penicillin',
        bloodType: 'O+',
        user: { email: 'khang@example.com' },
      },
      medicalRecord: {
        visitStep: 'DIAGNOSED',
        diagnosisName: 'Flu',
        bloodPressure: '120/80',
        prescription: { items: [{ medicineName: 'Paracetamol' }] },
      },
      labOrders: [{ testName: 'CBC', result: { resultText: 'Normal' } }],
      invoices: [{ totalAmount: new Prisma.Decimal(100000) }],
      bookingDate: new Date('2027-01-01'),
    };
    /** Which of the hidden things a role gets to see. */
    const seenBy = (permissions: Parameters<typeof redact>[1]) => {
      const text = JSON.stringify(redact(visit, permissions));
      return Object.entries({
        contact: '0988',
        email: 'khang@example.com',
        allergy: 'Penicillin',
        vitals: '120/80',
        diagnosis: 'Flu',
        result: 'Normal',
        prescription: 'Paracetamol',
        money: '100000',
      })
        .filter(([, mark]) => text.includes(mark))
        .map(([name]) => name);
    };

    it.each<[StaffRole, string[]]>([
      ['RECEPTIONIST', ['contact', 'email']],
      ['CASHIER', ['money']],
      ['NURSE', ['allergy', 'vitals']],
      ['TECHNICIAN', ['result']],
      ['PHARMACIST', ['allergy', 'prescription']],
      ['OWNER', ['money']],
      [
        'CLINICAL_LEAD',
        [
          'contact',
          'email',
          'allergy',
          'vitals',
          'diagnosis',
          'result',
          'prescription',
        ],
      ],
    ])('leaves a %s only what the role may see', (role, seen) => {
      expect(seenBy(staffUser(role).permissions)).toEqual(seen);
    });

    it('leaves patients everything about themselves', () => {
      expect(seenBy(patientUser().permissions)).toHaveLength(8);
    });

    it('never lets a password out', () => {
      const everything = staffUser(Object.values(StaffRole)).permissions;
      expect(redact(visit, everything)).not.toHaveProperty('password');
    });

    it('keeps the phone of the clinic staff, dates and amounts as they are', () => {
      const copy = redact(visit, staffUser('CASHIER').permissions);
      expect(copy.doctor.phone).toBe('0901');
      expect(copy.bookingDate).toBe(visit.bookingDate);
      expect(copy.invoices[0].totalAmount).toBe(visit.invoices[0].totalAmount);
      expect(visit.patientProfile.phone).toBe('0988');
    });
  });
});
