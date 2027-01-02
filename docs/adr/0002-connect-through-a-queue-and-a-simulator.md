# 0002. Outside systems are reached through a queue, and played by a simulator

Date: 31/12/2026. Status: accepted. Tasks: INT-00 to INT-06.

## Problem

A clinic has to send prescriptions to the national system, sign records
electronically, issue tax invoices, remind patients and see bank transfers.
Each of these can be slow, down, or answer after we stopped listening. A doctor
who signs must not wait for any of them. This is also a project to learn from:
there is no clinic, so there are no contracts and no accounts.

## Decision

1. **What must be sent is written down in the same transaction** as the thing
   itself, in `connection_jobs`. A signed prescription without its job cannot
   exist, and a doctor never waits.
2. **One worker sends** (`ConnectionWorker`). It takes a job by raising its
   number of attempts, so several backends can run it. After a failure it waits
   1, 5, 15, 60, 240 and then every 720 minutes, and never gives up. Only a clear
   "no" from the other side stops a job. Then somebody has to repair the reason
   and press "send again".
3. **Twice means once.** An answer can get lost, so everything is sent with a
   number that stays the same: the code of the prescription, our number of the
   invoice, the id of the message, the number of the bank transfer.
4. **One interface per system** in `src/core/connections/providers.ts`, chosen by
   `*_PROVIDER`. A real provider is one more class. In production the default is
   `none`: jobs wait, and nothing pretends to have been sent.
5. **The simulator is a server of its own**, not a class that says "yes". It goes
   through HTTP, passwords and signatures like the real one, and can be slow,
   fail, lose the answer or refuse. Whatever comes out of it says that it is
   simulated: PDF, invoice, QR code and screens.

## The signature

The signed document is a PDF with a PAdES signature: CMS with the certificate
in the signed part, and a timestamp of a second party. It is made from the
sealed snapshot, always in Vietnamese. It is checked before it is kept, and the
database refuses to change it afterwards. The key never comes to the backend,
which only sends the SHA-256 of the file, as with a remote signing service.
The certificates are real but nobody trusts them: a PDF reader shows the
signature as valid and the signer as unknown.

## Money

The patient's screen and the button in the bank app prove nothing. Only a notice
with the right HMAC signature, not older than some minutes, makes a receipt. The
id of the QR payment is the idempotency key of the receipt. Money that does not
fit (wrong amount, already paid, paid twice) is never thrown away: it goes on a
list for the cashier.

## Not known for sure

- The fields of decision 808/QD-BYT come from a copy of the text, not from the
  manual of the system. Before a real connection they must be compared with it.
  The real system has one password per doctor; here there is one for all.
- The FHIR export follows R4 with the codes of LOINC and ICD-10. There is no
  Vietnamese profile it was checked against.
