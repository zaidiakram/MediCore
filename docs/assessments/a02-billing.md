# A02 - Billing (+ A07 waiting list)

## Billing state machine
draft -> issued -> paid ; draft / issued -> void (paid cannot be voided; refunds are out of scope)

| Method | Endpoint (base /api/v1) | Who | Rule |
|---|---|---|---|
| POST | /invoices {encounter_id} | billing_officer | encounter must be finished; one non-void invoice per encounter |
| GET | /invoices?status= | billing_officer | list with totals |
| GET | /invoices/:id | billing_officer, admin, own patient | items, total, payment |
| POST | /invoices/:id/items | billing_officer | draft only; max 2 decimals |
| POST | /invoices/:id/issue | billing_officer | needs at least one item |
| POST | /invoices/:id/pay | billing_officer | Idempotency-Key header required; amount must equal total |
| POST | /invoices/:id/void {reason} | billing_officer | draft or issued only |

Total is always calculated from items (invoice_totals view). Payments are SANDBOX only (no real money):
one payment per invoice (unique invoice_id) and a unique idempotency_key, so a retried request returns the
first payment instead of charging twice.

## Waiting list (A07)
| Method | Endpoint | Who |
|---|---|---|
| POST | /waitlist {patient_id, doctor_id, preferred_date} | receptionist, admin, patient (self) |
| GET | /waitlist?doctor_id=&date=&status= | receptionist, admin |
| POST | /waitlist/:id/remove | receptionist, admin, own patient |

Status: waiting -> offered -> booked (or removed).
A database trigger on appointments does two things:
1. When an appointment is cancelled, the first waiting patient (same doctor, same day, oldest entry) gets
   status offered with the freed slot. FOR UPDATE SKIP LOCKED makes this safe under concurrency.
2. When an appointment is created for a waiting patient (same doctor, same day), the entry becomes booked.
Patient notification of the offer is added in A08 (email/SMS sandbox).