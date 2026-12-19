# A07 - Care workflow (part 2: lab orders/results and consent)

## Lab state machine
ordered -> sample_collected -> in_progress -> completed ; ordered / sample_collected -> cancelled

| Method | Endpoint (base /api/v1) | Who | Rule |
|---|---|---|---|
| POST | /encounters/:id/lab-orders | treating doctor | encounter open |
| GET | /lab-orders?status= | lab_technician | worklist, pending by default |
| GET | /lab-orders/:id | full or lab scope (policy) | includes result |
| POST | /lab-orders/:id/collect | lab_technician, nurse | ordered -> sample_collected |
| POST | /lab-orders/:id/start | lab_technician | sample_collected -> in_progress |
| POST | /lab-orders/:id/results | lab_technician | MRN must match; one result per order |
| POST | /lab-orders/:id/cancel | ordering doctor | only ordered / sample_collected |

Wrong-patient protection: the technician types the MRN from the sample label. If it does not match,
the result is not saved and LAB_PATIENT_MISMATCH is written to the audit log.
The flag is calculated by the server with a simple synthetic rule; it is not clinical advice.

## Consent
| Method | Endpoint | Who |
|---|---|---|
| GET | /patients/:id/consents | own patient, receptionist, admin |
| POST | /patients/:id/consents {consent_type} | own patient, receptionist, admin |
| POST | /patients/:id/consents/:type/revoke | own patient, receptionist, admin |

One active consent per type. Revoking treatment immediately removes doctor and nurse access.