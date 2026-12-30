# 0001. The visit is separate from the booking

Date: 29/12/2026. Status: accepted. Tasks: VISIT-01 to VISIT-09.

## Problem

`MedicalRecord.visitStep` and `Booking.status` carry six things at once: the
appointment, the visit, where the patient is, each order, the money and the
medicine. When two of them do not move together, the system has to block or
jump. Known results: a patient without tests cannot be diagnosed, saving a
prescription ends the visit while money is owed, somebody who leaves stays in
the queue, and tests live in two tables that hold the same thing.

## Decision

1. **`Visit` is a table of its own**, with or without a booking. The medical
   record, orders, charges and receipts belong to the visit.
2. **Each question has its own column.**

   | Question | Column |
   |---|---|
   | Did they come? | `Booking.appointment` |
   | Is the visit over? | `Visit.status` |
   | Where is the patient? | `Visit.station` |
   | How far is this order? | `VisitServiceOrder.progress` |
   | Is it paid? | `ChargeItem.status` |
   | Was the medicine handed out? | `Prescription.dispenseStatus` |

3. **One function decides.** `src/core/visits/visit-flow.ts` takes a state and
   an event and returns the new state or the reason it is blocked. It reads no
   database and no clock. `VisitStore` (`src/core/database/visit-store.ts`) is
   the only code that saves what it returns: it locks the visit, asks the
   function, saves the difference and adds a line to `visit_events`.
   `visit-writers.spec.ts` fails when other code writes these columns.
4. **The old columns become copies.** `Booking.status` (from arrival on),
   `MedicalRecord.visitStep`, `VisitServiceOrder.status` and the invoices are
   worked out from the visit, in the same transaction, by `visit-legacy.ts`.
   Today's screens read them until Phase 6 replaces those screens. No new code
   may read them to decide something.
5. **One orders table.** Lab orders move into `visit_service_orders`, keeping
   their ids. `performerType` says who does the work. The old tables stay in the
   database, unused, until the new screens are live.

## Choices worth knowing

- **A seventh station, `CHECKOUT`.** The plan lists six. After signing, the
  patient still pays or collects medicine: the doctor is free, the patient is
  not home.
- **Waiting to pay is not a station.** It follows from an unpaid fee and the
  setting "pay before". The queue shows it, `TAKE` refuses it, and it cannot
  disagree with the money.
- **Names.** The plan writes `Booking.status` and `VisitServiceOrder.status`. Those
  names are taken by the old columns, so the new ones are `appointment` and
  `progress` until the old ones are dropped.
- **A charge is paid whole or not at all.** Someone who pays part of the bill
  pays some of its lines. The old "part of an invoice" payment is refused.
- **Vital signs and approving results start switched off** in this database, by
  two rows in `system_configs`. The mockup has them on, and so has the code when
  there is no row, but no screen for either step exists before Phase 6.
  Without the rows, every patient would stop there.
- **Allergy text such as "không" becomes UNKNOWN**, not KNOWN: it is no
  substance, and somebody has to ask again anyway.

## What we did not choose

- *Two sets of tables kept in step.* Two places could each claim to be right.
- *Replacing everything at once.* 55 files of the interface read the old columns.
- *A state machine library.* The rules depend on orders, money and doctors
  together; a plain function is shorter and easy to test.

## Undoing it

The migration only adds columns and tables and lets three `bookingId` columns be
empty. The old tables and columns keep the old values. Going back means running
the previous version again; it would not see lab orders made after the
migration, and going back with real data has not been tried.

Later, when Phase 6 is live: drop `lab_orders`, `lab_results`, `visitStep` and
the old order status, and rename the new columns to the names in the plan.
