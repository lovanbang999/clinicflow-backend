import type { Messages } from '.';

export const en: Messages = {
  terms: {
    patient: 'patient',
    doctor: 'doctor',
    consultation: 'First consultation',
    generalCheckup: 'General check-up',
    none: 'none',
    minutes: '{count} minutes',
    bookingStatus: {
      PENDING: 'waiting for confirmation',
      CONFIRMED: 'confirmed',
      QUEUED: 'on the waiting list',
      CHECKED_IN: 'arrived, waiting for the doctor',
      IN_PROGRESS: 'with the doctor',
      AWAITING_RESULTS: 'waiting for results',
      COMPLETED: 'finished',
      CANCELLED: 'cancelled',
      NO_SHOW: 'did not come',
    },
    cancelReasons: {
      BUSY: 'no time',
      FEELS_BETTER: 'feels better',
      ELSEWHERE: 'went to another clinic',
      OTHER: 'another reason',
    },
    invoiceType: {
      CONSULTATION: 'Consultation',
      SERVICE: 'Services and tests',
      PHARMACY: 'Medicine',
      LAB: 'Lab tests',
    },
    invoiceStatus: {
      DRAFT: 'Draft',
      OPEN: 'Waiting for payment',
      ISSUED: 'Issued, waiting for payment',
      PAID: 'Paid',
      CANCELLED: 'Cancelled',
      REFUNDED: 'Refunded',
    },
  },

  notifications: {
    BOOKING_MOVED_DESK: {
      title: 'A patient changed the time',
      content: '{patientName} moved the appointment to {time} on {date}.',
    },
    RESULT_NEW: {
      title: 'New result',
      content: '{patientName}: there is a new result from the visit on {date}.',
    },
    FAMILY_VERIFIED: {
      title: 'The record of your relative is open',
      content: 'You can now read the medical record of {patientName}.',
    },
    FAMILY_REFUSED: {
      title: 'We could not open the record of your relative',
      content: 'The record of {patientName} stays closed. Reason: {reason}',
    },
    RESULT_CRITICAL: {
      title: 'Dangerous result',
      content:
        '{patientName}: {serviceName} cannot wait. Open the result and confirm what you will do.',
    },
    RESULT_ESCALATED: {
      title: 'Dangerous result without an answer',
      content:
        '{patientName}: nobody confirmed the result of {serviceName} within 10 minutes.',
    },
    MEDICINE_QUESTION: {
      title: 'Question from the pharmacy',
      content: '{patientName}, {medicineName}: {question}',
    },
    MEDICINE_ANSWERED: {
      title: 'The doctor answered',
      content: '{patientName}, {medicineName}: {answer}',
    },
    DISCOUNT_REQUESTED: {
      title: 'Discount waiting for approval',
      content: '{staffName} asks for {percent}% off for {patientName}.',
    },
    DISCOUNT_APPROVED: {
      title: 'Discount approved',
      content: '{percent}% off for {patientName}. You can collect the payment.',
    },
    DISCOUNT_REFUSED: {
      title: 'Discount declined',
      content: '{percent}% off for {patientName} was declined.',
    },
    REQUEST_NEW: {
      title: 'New online request',
      content:
        '{patientName} asks for {count} services. Please confirm the time.',
    },
    REQUEST_TO_REVIEW: {
      title: 'Online request to review',
      content: '{patientName} asks for {count} services before the visit.',
    },
    REQUEST_REVIEWED: {
      title: 'Your request was reviewed',
      content:
        'The doctor has reviewed the services you asked for. You pay only for the approved ones, at the clinic.',
    },
    REQUEST_CONFIRMED: {
      title: 'Your appointment time is confirmed',
      content:
        'We are waiting for you on {date} at {time}. The doctor reviews the services you asked for.',
    },
    REQUEST_DECLINED: {
      title: 'We cannot take your request',
      content: 'Reason: {reason}',
    },
    LEAVE_REQUESTED: {
      title: 'New leave request',
      content: '{doctorName} asks for leave from {from} to {to}.',
    },
    LEAVE_APPROVED: {
      title: 'Leave approved',
      content: 'Your leave from {from} to {to} is approved.',
    },
    LEAVE_REFUSED: {
      title: 'Leave declined',
      content: 'Your leave from {from} to {to} was declined. Reason: {reason}',
    },
    INCIDENT_SEVERE: {
      title: 'Serious incident',
      content:
        '{number}, level {level}. Please call the person who reported it now.',
    },
    DISEASE_DUE: {
      title: 'Report to the health station',
      content:
        'Visit {visitCode}: the commune health station has to know before {time}.',
    },
    MEDICINE_RECALLED: {
      title: 'Batch recalled',
      content: '{medicineName}, batch {lot}. {count} patients received it.',
    },
    RESULTS_READY_DOCTOR: {
      title: 'Test results are ready',
      content:
        '{patientName} has finished every ordered test. You can write the conclusion.',
    },
    RESULTS_READY_PATIENT: {
      title: 'Your test results are ready',
      content:
        'All your results are in. Please go back to the consultation room to see the doctor.',
    },
    ORDERS_TO_BILL: {
      title: 'New orders to collect payment for',
      content:
        '{patientName} has new diagnostic orders. Please collect the payment at the desk.',
    },
    ORDERS_TO_PAY: {
      title: 'New orders from your doctor',
      content:
        'Your doctor has ordered diagnostic services. Please go to the cashier to pay.',
    },
    PRESCRIPTION_NEW: {
      title: 'New prescription',
      content:
        '{patientName} has finished the visit and has a prescription. Please prepare the medicine.',
    },
    DIRECT_SERVICES_TO_BILL: {
      title: 'Services booked directly',
      content:
        '{patientName} has booked {count} services directly. Please collect the payment.',
    },
    PATIENT_TURN: {
      title: 'It is your turn',
      content:
        'Dr. {doctorName} is waiting for you. Please go to the consultation room.',
    },
    PATIENT_IN_QUEUE_DESK: {
      title: 'A patient joined the queue',
      content: '{patientName} joined the queue with number {position}.',
    },
    PATIENT_IN_QUEUE_DOCTOR: {
      title: 'New patient in your queue',
      content:
        '{patientName}, number {position}, has arrived and is waiting for you.',
    },
    BOOKING_CREATED_DESK: {
      title: 'New appointment',
      content: '{patientName} has just booked: {serviceName}.',
    },
    BOOKING_STATUS_DESK: {
      title: 'Appointment changed',
      content: 'Appointment of {patientName}: {status}.',
    },
    BOOKING_CANCELLED_DESK: {
      title: 'Appointment cancelled',
      content:
        'The appointment of {patientName} was cancelled. Reason: {reason}.',
    },
    PAYMENT_DUE: {
      title: 'Service waiting for payment',
      content:
        '{patientName} has finished the consultation. Please collect the payment for: {serviceName}.',
    },
    BOOKING_PROCESSING: {
      title: 'Your time is held',
      content:
        '{patientName}: with {doctorName} on {date} at {time}. The clinic will confirm it.',
    },
    BOOKING_CONFIRMED: {
      title: 'Appointment confirmed',
      content: '{patientName}: with {doctorName} on {date} at {time}.',
    },
    BOOKING_PROMOTED: {
      title: 'Appointment confirmed',
      content:
        'Your appointment for {serviceName} moved from the waiting list to confirmed.',
    },
    BOOKING_CANCELLED: {
      title: 'Appointment cancelled',
      content: 'The appointment of {patientName} on {date} was cancelled.',
    },
    BOOKING_MOVED: {
      title: 'Appointment moved',
      content:
        'The appointment of {patientName} is now on {date} at {time}, with {doctorName}.',
    },
    BOOKING_REMINDER: {
      title: 'Appointment reminder',
      content: '{patientName}: with {doctorName} on {date} at {time}.',
    },
    PRESCRIPTION_READY: {
      title: 'New prescription',
      content:
        '{patientName}: the doctor wrote a prescription at the visit on {date}.',
    },
    VISIT_FINISHED: {
      title: 'The doctor signed the record',
      content:
        'See the advice from the visit on {date}, patient: {patientName}.',
    },
    INVOICE_ISSUED: {
      title: 'New invoice',
      content: 'Invoice {invoiceNumber} ({invoiceType}) has been issued.',
    },
    PAYMENT_RECEIVED: {
      title: 'New payment',
      content: '{patientName} paid invoice {invoiceNumber} ({amount}).',
    },
    LAB_WORK_NEW: {
      title: 'New lab order',
      content: '{patientName} has paid. Please perform the ordered lab tests.',
    },
    LAB_PAYMENT_CONFIRMED: {
      title: 'Payment for lab tests received',
      content:
        'We have received your payment. Please go to the diagnostics area.',
    },
    OFF_DAY_REQUESTED: {
      title: 'New day-off request',
      content: 'Dr. {doctorName} asks for {date} off. Reason: {reason}.',
    },
    OFF_DAY_APPROVED: {
      title: 'Day-off request approved',
      content: 'Your request for {date} off was approved.',
    },
    OFF_DAY_REJECTED: {
      title: 'Day-off request declined',
      content: 'Your request for {date} off was declined.',
    },
    EMERGENCY_OPENED_LEAD: {
      title: 'Emergency access to a record',
      content:
        '{doctorName} opened the record of {patientName} through emergency access. Reason: {reason}.',
    },
    EMERGENCY_OPENED_PATIENT: {
      title: 'Emergency access to your record',
      content: 'Dr. {doctorName} opened your medical record. Reason: {reason}.',
    },
    PATIENT_REGISTERED: {
      title: 'New patient account',
      content: '{patientName} has just created a patient account.',
    },
  },

  emails: {
    layout: {
      automatic: 'This email was sent automatically by {brandName}.',
      noReply: 'Please do not reply to this email.',
      rights: 'All rights reserved.',
      regards: 'Kind regards,',
      team: 'The {brandName} team',
      greeting: 'Hello {name},',
    },
    fields: {
      bookingId: 'Appointment code',
      duration: 'Length',
      bookingDate: 'Date',
      time: 'Time',
      queuePosition: 'Waiting number',
      estimatedWait: 'Expected wait',
      invoiceNumber: 'Invoice number',
      invoiceDate: 'Issued on',
      invoiceType: 'Invoice type',
      totalAmount: 'Total',
      email: 'Sign-in email',
      tempPassword: 'Temporary password',
    },
    booking: {
      action: 'See my appointments',
      details: 'Appointment details',
      notes: 'Before you come',
      arrive: 'Please arrive 10 minutes early to check in.',
      bring:
        'Bring an identity document, and your earlier medical records and prescriptions if you have any.',
      change:
        'You can move or cancel for free under Appointments until the appointment begins.',
      help: 'If you have any questions, please contact the clinic.',
    },
    verification: {
      subject: 'Your confirmation code - {brandName}',
      heading: 'Confirm your account',
      intro:
        'Thank you for creating an account at {brandName}. Please use this code to confirm your email:',
      warningTitle: 'Please note',
      warning: 'The code works for 15 minutes. Do not share it with anybody.',
      ignore: 'If you did not create an account, please ignore this email.',
    },
    passwordReset: {
      subject: 'Reset your password - {brandName}',
      heading: 'Reset your password',
      intro:
        'We received a request to reset the password of your {brandName} account. Please use this code:',
      ignore:
        'If you did not ask for this, please ignore this email. Your password stays the same.',
    },
    welcome: {
      subject: 'Welcome to {brandName}',
      heading: 'Your account is ready',
      intro: 'Your {brandName} account is active. You can now:',
      book: 'Book a visit online with the doctor and time you choose.',
      queue: 'Follow your queue number and expected waiting time.',
      records:
        'Look up your medical records, test results, prescriptions and invoices.',
      action: 'Sign in',
    },
    tempPassword: {
      subject: 'Your {brandName} account is ready',
      heading: 'Account and temporary password',
      intro:
        'The clinic has created a {brandName} account for you. Your sign-in details:',
      warning: 'You need to change this password the first time you sign in.',
      action: 'Sign in and change password',
    },
    bookingConfirmation: {
      subject: 'Appointment confirmed - {brandName}',
      subjectPending: 'We are processing your appointment - {brandName}',
      heading: 'Your appointment',
      queuedTitle: 'On the waiting list',
      queued: 'We will tell you as soon as a doctor is available.',
      pendingTitle: 'Being processed',
      pending: 'We have received your appointment and are scheduling it.',
      confirmedTitle: 'Confirmed',
      confirmed: 'Your appointment at {brandName} is confirmed.',
    },
    queuePromotion: {
      subject: 'Your appointment is confirmed - {brandName}',
      heading: 'Appointment confirmed',
      statusTitle: 'Confirmed',
      status:
        'A place became free. Your appointment moved from the waiting list to confirmed.',
    },
    bookingCancellation: {
      subject: 'Appointment cancelled - {brandName}',
      heading: 'Appointment cancelled',
      statusTitle: 'Cancelled',
      status: 'Your appointment at {brandName} was cancelled.',
      mistake:
        'If you did not ask to cancel it, please contact the clinic right away.',
      action: 'Book a new appointment',
    },
    bookingMoved: {
      subject: 'Your appointment was moved - {brandName}',
      heading: 'Appointment moved',
      statusTitle: 'New time',
      status:
        'The front desk of {brandName} moved your appointment. This is the new time.',
      problem: 'If this does not suit you, please call the clinic.',
    },
    bookingReminder: {
      subject: 'Reminder of your appointment - {brandName}',
      heading: 'Appointment reminder',
      statusTitle: 'Coming up',
      status: 'You have an upcoming appointment at {brandName}.',
    },
    postVisit: {
      subject: 'Your record is ready - {brandName}',
      heading: 'Your record is ready',
      intro:
        'Thank you for visiting {brandName}. Your record is ready. Sign in to read it.',
      action: 'See my record',
    },
    invoice: {
      subject: 'Invoice {invoiceNumber} - {brandName}',
      heading: 'Your invoice',
      intro: 'This is the invoice for the services you used at {brandName}.',
      details: 'Invoice details',
      action: 'See the invoice',
      help: 'If you have questions about the cost, please contact the cashier.',
    },
  },

  assistant: {
    HEALTH:
      'I cannot answer questions about symptoms, illnesses, medicines or test results. Please call the clinic to talk to somebody with medical training, or book a visit with a doctor.',
    DANGER:
      'If this is an emergency, call 115 now or go to the nearest emergency department. Do not wait for an answer here and do not book a visit.',
    UNAVAILABLE:
      'The assistant cannot answer right now. Please try again in a few minutes, or call the clinic.',
  },

  document: {
    titles: {
      RECORD: 'Outpatient medical record',
      PRESCRIPTION: 'Prescription',
      REPLACEMENT: 'Replacement prescription',
      SUMMARY: 'Medical record summary',
      TRANSFER: 'Letter of transfer to another facility',
      ADDENDUM: 'Addition to a medical record',
    },
    form: 'Form 15/BV-01',
    visitCode: 'Visit number',
    patientCode: 'Patient code',
    prescriptionCode: 'Prescription code',
    codeLater: 'Given after signing',
    phoneNumber: 'Phone',
    notWritten: 'Not recorded',
    none: 'None',
    parts: {
      person: 'I. Personal details',
      reason: 'II. Reason for the visit',
      history: 'III. History',
      exam: 'IV. Examination',
      specialties: 'Other specialties in the same visit',
      summary: 'Summary',
      addenda: 'Additions and corrections after signing',
      addendumReason: 'Reason for the addition or correction',
      addendumContent: 'What is added or corrected',
      medicines: 'Medicines',
      advice: 'Advice',
      course: 'Course and examination',
      results: 'Relevant test results',
      diagnosis: 'Diagnosis',
      treatment: 'Treatment',
      recordSummary: 'Summary of the record',
      transfer: 'Transfer',
      commitment: 'Declaration of the patient or representative',
    },
    fullName: 'Full name',
    born: 'Date of birth',
    age: '{years} years old',
    ageMonths: '{months} months old',
    gender: 'Sex',
    genders: { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' },
    nationalId: 'National ID',
    occupation: 'Occupation',
    ethnicity: 'Ethnic group',
    nationality: 'Nationality',
    address: 'Address',
    arrivedAt: 'Arrived at',
    addedTo: 'Added to record number',
    recordSignedAt: 'Record signed at',
    illness: 'Present illness',
    ownHistory: 'Past history',
    allergies: 'Allergies',
    allergiesNone: 'Asked, none',
    allergiesUnknown: 'Could not be asked',
    familyHistory: 'Family history',
    general: 'General condition',
    vitals: {
      pulse: 'Pulse',
      temperature: 'Temperature',
      bloodPressure: 'Blood pressure',
      breathing: 'Breathing rate',
      weight: 'Weight',
      oxygen: 'Oxygen saturation',
      perMinute: 'per minute',
      notMeasured: 'Not measured',
    },
    organs: {
      heart: 'Circulation',
      lungs: 'Breathing',
      abdomen: 'Digestion',
      kidneys: 'Kidneys and urinary tract',
      nerves: 'Nerves and mental state',
      joints: 'Muscles, bones and joints',
      ent: 'Ear, nose and throat',
      teeth: 'Teeth and jaw',
      eyes: 'Eyes',
      endocrine: 'Hormones and nutrition',
      gynecology: 'Gynaecology',
      other: 'Other',
    },
    testResults: 'Summary of test results',
    notDone: 'Ordered but not done',
    flags: {
      LOW: 'low',
      HIGH: 'high',
      CRITICAL_LOW: 'very low',
      CRITICAL_HIGH: 'very high',
    },
    firstDiagnosis: 'First diagnosis',
    procedures: 'Done in the clinic',
    mainDiagnosis: 'Main diagnosis',
    otherDiagnoses: 'Other diagnoses',
    treatment: 'Treatment',
    noMedicine: 'No medicine',
    outcome: 'Condition on leaving',
    outcomes: {
      STABLE_HOME: 'Stable, went home',
      IMPROVED_OUTPATIENT: 'Better, treated as an outpatient',
      UNCHANGED: 'Unchanged',
      WORSE_TRANSFERRED: 'Worse, transferred',
      PATIENT_REQUEST: 'Left at their own request',
    },
    nextSteps: 'Next steps',
    followUp: 'Come back around {date}.',
    medicineCount: '{number} medicines in total',
    dose: '{dose} each time',
    days: 'for {number} days',
    routes: {
      ORAL: 'By mouth',
      SUBLINGUAL: 'Under the tongue',
      TOPICAL: 'On the skin',
      INHALED: 'Inhaled',
      EYE_DROPS: 'Eye drops',
      EAR_DROPS: 'Ear drops',
      NASAL: 'In the nose',
      RECTAL: 'In the rectum',
      VAGINAL: 'In the vagina',
      IM: 'Injection into a muscle',
      IV: 'Injection into a vein',
      SC: 'Injection under the skin',
    },
    frequencies: {
      ONCE_DAILY: 'once a day',
      TWICE_DAILY: 'twice a day',
      THREE_DAILY: '3 times a day',
      FOUR_DAILY: '4 times a day',
      EVERY_4H: 'every 4 hours',
      EVERY_6H: 'every 6 hours',
      EVERY_8H: 'every 8 hours',
      EVERY_12H: 'every 12 hours',
      ONCE_WEEKLY: 'once a week',
      AS_NEEDED: 'when needed',
    },
    timings: {
      MORNING: 'in the morning',
      NOON: 'at noon',
      EVENING: 'in the evening',
      BEDTIME: 'at bedtime',
      BEFORE_MEAL: 'before a meal',
      WITH_MEAL: 'with a meal',
      AFTER_MEAL: 'after a meal',
    },
    accompaniedBy: 'Brought by',
    replaces:
      'Replaces prescription {code}. Reason: {reason}. Stop the medicines of the old one.',
    replaced:
      'This prescription is no longer valid. It was replaced by {code}.',
    followOrder: 'Take the medicines as prescribed.',
    warning:
      'If anything feels wrong while you take them, call the clinic or go to the nearest hospital. Buy the medicines within 5 days.',
    bringAgain: 'Please bring this prescription to your next visit.',
    emergency: 'Emergency transfer',
    dear: 'To',
    introduces: '{clinic} refers to you:',
    clinicalSigns: 'Clinical signs',
    done: 'Treatment and medicines given',
    prescribed: 'Medicines prescribed',
    condition: 'Condition at transfer',
    transferReason: 'Reason for transfer',
    transferReasons: {
      BEYOND_CAPABILITY: 'Beyond what the clinic can treat',
      TECHNICAL_LEVEL: 'Needs a facility of a higher technical level',
      PATIENT_REQUEST: 'Asked for by the patient or representative',
    },
    plan: 'Suggested treatment',
    planByReceiver: 'Up to the receiving facility',
    transport: 'Transport',
    transports: {
      AMBULANCE_115: 'Ambulance 115',
      RECEIVER_AMBULANCE: 'Ambulance of the receiving facility',
      ON_OWN: 'On their own',
    },
    companion: 'Accompanied by',
    contact: 'Contact at the receiving facility',
    commitment:
      'I ask to be transferred to another facility and take responsibility for this decision.',
    commitmentSign: 'Name, relation to the patient, signature, date and time:',
    doctor: 'Examining doctor',
    prescriber: 'Prescribing doctor',
    representative: 'For the clinic, the treating doctor',
    signedAt: 'Signed at {time}',
    unsigned: 'Not signed',
    license: 'Licence {number}',
  },

  /** The Excel file of the revenue report. */
  report: {
    byDay: 'By day',
    byMonth: 'By month',
    byDoctor: 'By doctor',
    byService: 'By service',
    byMethod: 'By payment method',
    basis: 'Money collected minus refunds, in dong',
    day: 'Day',
    month: 'Month',
    doctor: 'Doctor',
    service: 'Service',
    method: 'Payment method',
    visits: 'Visits',
    receipts: 'Receipts',
    count: 'Times',
    consultation: 'Consultations',
    services: 'Services',
    ordered: 'Services ordered',
    medicine: 'Medicine',
    other: 'Other',
    discount: 'Discounts',
    refunded: 'Refunded',
    net: 'Collected',
    total: 'Total',
    medicineRow: 'Medicine, not split by doctor',
    otherRow: 'Not linked to a doctor',
  },
  receipt: {
    title: 'RECEIPT',
    refundTitle: 'REFUND RECEIPT',
    consultation: 'Consultation fee',
    time: 'Time',
    patient: 'Patient',
    patientCode: 'Patient code',
    visit: 'Visit',
    discount: 'Discount',
    total: 'Paid',
    refunded: 'Refunded',
    method: 'Method',
    methods: {
      CASH: 'Cash',
      BANK_TRANSFER: 'Bank transfer',
      CARD: 'Card',
      INSURANCE: 'Insurance',
    },
    cashier: 'Cashier',
    inWords: 'In words',
    cashGiven: 'Cash given',
    change: 'Change',
    reprint: 'REPRINT, copy {number}',
    original: 'For receipt',
    signature: 'Signature of who receives the money',
    notInvoice: 'This receipt does not replace the electronic invoice.',
  },

  messages: {
    loginCode:
      '{clinic}: your sign-in code is {code}, valid for {minutes} minutes. Give it to nobody, not even to our staff.',
    reminder:
      '{clinic}: you have an appointment on {date} at {time}. Code {code}. To change it, sign in or call {phone}.',
    moved:
      '{clinic}: your appointment {code} was moved to {date} at {time}. If this does not suit you, call {phone}.',
  },

  signedPdf: {
    seal: 'Hash of the record (SHA-256): {hash}',
    addendumSeal:
      'Hash of the addition, chained to the record (SHA-256): {hash}',
    simulated:
      'Simulated signature, for trying out only. It has no legal value.',
    page: 'Page {page} of {total}',
  },

  nationalPrescription: {
    outpatient: 'Outpatient',
    unknownAddress: 'Not recorded',
  },

  taxInvoice: {
    kinds: {
      SINGLE: 'ELECTRONIC INVOICE',
      DAILY: 'ELECTRONIC INVOICE',
      REPLACEMENT: 'REPLACEMENT ELECTRONIC INVOICE',
      ADJUSTMENT: 'ADJUSTMENT ELECTRONIC INVOICE',
    },
    waiting:
      'This invoice is waiting to be sent. This page is a preview and not valid for taxes yet.',
    sample: 'Sample invoice, not valid for tax. It was made by a simulator.',
    official: 'Official number',
    authority: 'Code of the tax authority',
    lookup: 'Lookup code',
    taxCode: 'Tax code',
    buyer: 'Buyer',
    address: 'Address',
    original: 'For invoice',
    reason: 'Reason',
    number: 'No.',
    name: 'Service or product',
    quantity: 'Quantity',
    amount: 'Amount',
    total: 'Total',
  },

  invoiceExport: {
    invoiceNumber: 'Invoice number',
    bookingCode: 'Appointment code',
    patientName: 'Patient name',
    patientCode: 'Patient code',
    invoiceType: 'Invoice type',
    totalAmount: 'Total (VND)',
    paidAmount: 'Paid (VND)',
    status: 'Status',
    paidAt: 'Paid on',
  },
};
