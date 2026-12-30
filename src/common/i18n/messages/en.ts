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
      title: 'We are processing your appointment',
      content: 'Your appointment for {serviceName} is being processed.',
    },
    BOOKING_CONFIRMED: {
      title: 'Appointment confirmed',
      content: 'Your appointment for {serviceName} is confirmed.',
    },
    BOOKING_PROMOTED: {
      title: 'Appointment confirmed',
      content:
        'Your appointment for {serviceName} moved from the waiting list to confirmed.',
    },
    BOOKING_CANCELLED: {
      title: 'Appointment cancelled',
      content: 'Your appointment for {serviceName} on {date} was cancelled.',
    },
    BOOKING_REMINDER: {
      title: 'Appointment reminder',
      content: 'You have an appointment for {serviceName} on {date} at {time}.',
    },
    PRESCRIPTION_READY: {
      title: 'Your prescription is ready',
      content: 'The prescription from your {serviceName} visit is ready.',
    },
    VISIT_FINISHED: {
      title: 'Visit finished',
      content:
        'Thank you for visiting {brandName}. Your {serviceName} visit is finished.',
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
      doctorName: 'Doctor',
      serviceName: 'Service',
      duration: 'Length',
      bookingDate: 'Date',
      time: 'Time',
      queuePosition: 'Waiting number',
      estimatedWait: 'Expected wait',
      diagnosisName: 'Diagnosis',
      invoiceNumber: 'Invoice number',
      invoiceDate: 'Issued on',
      invoiceType: 'Invoice type',
      totalAmount: 'Total',
      email: 'Sign-in email',
      tempPassword: 'Temporary password',
    },
    booking: {
      details: 'Appointment details',
      notes: 'Before you come',
      arrive: 'Please arrive 10 minutes early to check in.',
      bring:
        'Bring an identity document, and your earlier medical records and prescriptions if you have any.',
      change:
        'To change or cancel, please tell us at least 24 hours in advance.',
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
      action: 'See my appointments',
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
    bookingReminder: {
      subject: 'Reminder of your appointment - {brandName}',
      heading: 'Appointment reminder',
      statusTitle: 'Coming up',
      status: 'You have an upcoming appointment at {brandName}.',
    },
    postVisit: {
      subject: 'Your visit is finished - {brandName}',
      subjectPrescription: 'Your prescription is ready - {brandName}',
      heading: 'About your visit',
      intro:
        'Thank you for visiting {brandName}. Your visit with Dr. {doctorName} is finished.',
      details: 'Summary of the visit',
      prescriptionTitle: 'Collect your medicine',
      prescription:
        'The doctor has written a prescription for you. You can collect the medicine at the clinic pharmacy.',
      records:
        'Sign in to see your medical records, test results and prescriptions.',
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
    cannotAnswer:
      'Sorry, I could not handle this request. Please try again or contact the front desk.',
    askAgain:
      'Sorry, I could not handle this request. Please try again or ask a more specific question.',
    busy: 'The assistant is getting too many questions. Please try again in a few minutes or call the clinic.',
    offline:
      'The assistant is not available right now. Please call the clinic to talk to somebody.',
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
    notInvoice: 'This receipt does not replace the electronic invoice.',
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
