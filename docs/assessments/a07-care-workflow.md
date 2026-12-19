# A07 - Care workflow (part 1: encounters, diagnoses, prescriptions)

## State machine
Appointment : scheduled -> checked_in -> completed (scheduled/checked_in -> cancelled)
Encounter   : in_progress -> finished
Prescription: active -> cancelled

Every transition is a conditional UPDATE (WHERE status = expected), so two requests at the same time
cannot both move the same record.

| Method | Endpoint (base /api/v1) | Who | Rule |
|---|---|---|---|
| POST | /appointments/:id/check-in | receptionist, nurse, admin | only from scheduled |
| POST | /encounters | treating doctor | appointment checked_in, treatment consent, one encounter per appointment |
| GET | /encounters/:id | full-scope access (policy) | returns diagnoses and prescriptions |
| POST | /encounters/:id/diagnoses | treating doctor | encounter open, ICD-10 style code |
| POST | /encounters/:id/prescriptions | treating doctor | encounter open, 1-365 days, same medicine not active twice |
| POST | /encounters/:id/finish | treating doctor | needs a diagnosis; completes the appointment in the same transaction |
| POST | /prescriptions/:id/cancel | prescribing doctor | only active/draft |

Notes: encounter row is locked (SELECT ... FOR UPDATE) while changing it. "Same medicine active twice" is a
partial unique index. Denied attempts are audited outside the transaction so they are not rolled back.
Known limitation: check-in is not restricted to the appointment day.