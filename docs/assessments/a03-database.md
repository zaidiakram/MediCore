# A03 - Clinical relational database

## Run
~~~powershell
docker compose up -d
Get-Content -Raw database\migrations\001_initial_schema.sql | docker compose exec -T db psql -U medicore -d medicore -v ON_ERROR_STOP=1
Get-Content -Raw database\seeds\001_demo_data.sql | docker compose exec -T db psql -U medicore -d medicore -v ON_ERROR_STOP=1
~~~
Database runs on `localhost:5434` (ports 5432/5433 are used by other local projects).

## ER diagram
~~~mermaid
erDiagram
  users ||--o| staff : "is"
  users ||--o| patients : "is"
  departments ||--o{ staff : has
  staff ||--o{ provider_schedules : has
  patients ||--o{ appointments : books
  staff ||--o{ appointments : "doctor for"
  appointments ||--o| encounters : becomes
  encounters ||--o{ diagnoses : has
  encounters ||--o{ prescriptions : has
  encounters ||--o{ lab_orders : has
  lab_orders ||--o{ lab_results : has
  patients ||--o{ invoices : billed
  invoices ||--o{ invoice_items : contains
  patients ||--o{ consents : gives
  users ||--o{ audit_logs : "acts in"
~~~

## Design decisions
| Decision | Why |
|---|---|
| Plain SQL migrations | Full control of PostgreSQL features such as exclusion constraints and triggers. |
| `EXCLUDE USING gist` on appointments | The database itself blocks overlapping doctor (and patient) appointments, even when two requests arrive at the same moment. Cancelled appointments free the slot. |
| Composite foreign keys `(encounter_id, patient_id)` | A prescription or lab order can never be linked to another patient's encounter. |
| `idempotency_key` + `version` on appointments | Safe retries (no duplicate booking) and optimistic locking. |
| Invoice total is a view | Total is always calculated from items, never stored twice. |
| Append-only audit trigger | Audit history cannot be edited or deleted. |
| One active consent per type | Partial unique index keeps consent state clear. |
| UUID ids | IDs cannot be guessed (helps against IDOR). |

## Verified behaviour
- Overlapping doctor appointment -> rejected by `no_doctor_double_booking`.
- `DELETE FROM audit_logs` -> rejected (`audit_logs is append-only`).