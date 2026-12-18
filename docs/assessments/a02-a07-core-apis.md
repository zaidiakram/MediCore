# A02 / A07 - Core hospital APIs and appointment workflow

Base URL: `http://localhost:4100/api/v1` - all endpoints need `Authorization: Bearer <token>`.
Field names use snake_case. Lists return `{ data, meta: { page, limit, total } }`.

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | /patients | receptionist, admin | Patient + consent + audit in one transaction. MRN generated. |
| GET | /patients?search=&page=&limit= | receptionist, admin | Demographics only. |
| GET | /patients/:id | all (policy) | Record-level access, see A04. |
| GET | /departments | all | |
| GET | /doctors?department_id= | all | |
| GET | /doctors/:id/availability?date=YYYY-MM-DD | all | Free 30-min slots in the doctor's time zone. |
| POST | /appointments | receptionist, admin, patient (self) | Optional `Idempotency-Key` header. |
| GET | /appointments?date=&doctor_id=&status= | patient (own), doctor (own), nurse (department), receptionist, admin | |
| POST | /appointments/:id/cancel | receptionist, admin, own patient, own doctor | Frees the slot. |

## Booking rules (enforced on the server)
| Rule | Where | Error |
|---|---|---|
| No overlapping doctor appointments | PostgreSQL exclusion constraint (works even for simultaneous requests) | 409 SLOT_TAKEN |
| No overlapping patient appointments | PostgreSQL exclusion constraint | 409 PATIENT_BUSY |
| Must be inside doctor schedule (doctor time zone) | API check | 422 OUTSIDE_SCHEDULE |
| Must be in the future | API check | 422 IN_PAST |
| Retry-safe | `Idempotency-Key` unique column; repeat returns the first result | 200 + idempotent_replay |
| Only scheduled/checked_in can be cancelled | Conditional UPDATE | 409 INVALID_STATE |

## Concurrency decision
Overlap is prevented by the database, not by "check then insert" in code, because two requests can pass
the check at the same moment. The test `only one of two simultaneous bookings wins` proves it.

## Not yet done (next steps)
Waiting list, encounter lifecycle, prescription and lab transitions (step 6).