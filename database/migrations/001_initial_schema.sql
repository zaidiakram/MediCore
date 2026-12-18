-- 001: MediCore initial schema
BEGIN;

CREATE TABLE schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- password hashing for seed data
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- needed for no-overlap rule

-- ================= People & organisation =================
CREATE TABLE departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('patient','receptionist','doctor','nurse',
                                               'lab_technician','billing_officer','admin')),
  is_active      BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE staff (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL UNIQUE REFERENCES users(id),
  department_id  UUID REFERENCES departments(id),
  first_name     TEXT NOT NULL,
  last_name      TEXT NOT NULL,
  specialty      TEXT,
  license_no     TEXT UNIQUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE patients (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID UNIQUE REFERENCES users(id),   -- NULL = patient has no login
  mrn            TEXT NOT NULL UNIQUE,               -- medical record number
  first_name     TEXT NOT NULL,
  last_name      TEXT NOT NULL,
  date_of_birth  DATE NOT NULL CHECK (date_of_birth > DATE '1900-01-01'),
  gender         TEXT CHECK (gender IN ('male','female','other','unknown')),
  phone          TEXT,
  email          TEXT,
  address        TEXT,
  is_synthetic   BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE provider_schedules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id     UUID NOT NULL REFERENCES staff(id),
  day_of_week  SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),  -- 0 = Sunday
  start_time   TIME NOT NULL,
  end_time     TIME NOT NULL,
  timezone     TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  CHECK (end_time > start_time),
  UNIQUE (staff_id, day_of_week, start_time)
);

-- ================= Appointments =================
CREATE TABLE appointments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id       UUID NOT NULL REFERENCES patients(id),
  doctor_id        UUID NOT NULL REFERENCES staff(id),
  department_id    UUID REFERENCES departments(id),
  starts_at        TIMESTAMPTZ NOT NULL,
  ends_at          TIMESTAMPTZ NOT NULL,
  status           TEXT NOT NULL DEFAULT 'scheduled'
                   CHECK (status IN ('scheduled','checked_in','completed','cancelled','no_show')),
  reason           TEXT,
  idempotency_key  TEXT UNIQUE,                 -- stops duplicate bookings on retry
  version          INTEGER NOT NULL DEFAULT 1,  -- optimistic locking
  created_by       UUID REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  UNIQUE (id, patient_id),
  -- CAPSTONE RULE: a doctor can never have two active appointments at the same time
  CONSTRAINT no_doctor_double_booking EXCLUDE USING gist (
    doctor_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('scheduled','checked_in')),
  -- a patient also cannot be in two appointments at the same time
  CONSTRAINT no_patient_double_booking EXCLUDE USING gist (
    patient_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('scheduled','checked_in'))
);

-- ================= Clinical care =================
CREATE TABLE encounters (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id  UUID UNIQUE,
  patient_id      UUID NOT NULL REFERENCES patients(id),
  doctor_id       UUID NOT NULL REFERENCES staff(id),
  status          TEXT NOT NULL DEFAULT 'in_progress'
                  CHECK (status IN ('planned','in_progress','finished','cancelled')),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at        TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at >= started_at),
  UNIQUE (id, patient_id),
  -- encounter must belong to the SAME patient as its appointment
  FOREIGN KEY (appointment_id, patient_id) REFERENCES appointments(id, patient_id)
);

CREATE TABLE diagnoses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id  UUID NOT NULL REFERENCES encounters(id),
  code          TEXT NOT NULL,          -- ICD-10 style code
  description   TEXT NOT NULL,
  recorded_by   UUID NOT NULL REFERENCES staff(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE prescriptions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id     UUID NOT NULL,
  patient_id       UUID NOT NULL,
  prescribed_by    UUID NOT NULL REFERENCES staff(id),
  medication_name  TEXT NOT NULL,
  dosage           TEXT NOT NULL,
  frequency        TEXT NOT NULL,
  duration_days    INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 365),
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('draft','active','completed','cancelled')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id)
);

CREATE TABLE lab_orders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id  UUID NOT NULL,
  patient_id    UUID NOT NULL,
  ordered_by    UUID NOT NULL REFERENCES staff(id),
  test_code     TEXT NOT NULL,
  test_name     TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'ordered'
                CHECK (status IN ('ordered','sample_collected','in_progress','completed','cancelled')),
  ordered_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ,
  -- lab order can never point to another patient's encounter
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id)
);

CREATE TABLE lab_results (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_order_id    UUID NOT NULL REFERENCES lab_orders(id),
  value_numeric   NUMERIC(12,4),
  value_text      TEXT,
  unit            TEXT,
  reference_low   NUMERIC(12,4),
  reference_high  NUMERIC(12,4),
  flag            TEXT CHECK (flag IN ('normal','low','high','critical')),
  resulted_by     UUID NOT NULL REFERENCES staff(id),
  resulted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (value_numeric IS NOT NULL OR value_text IS NOT NULL),
  CHECK (reference_low IS NULL OR reference_high IS NULL OR reference_low <= reference_high)
);

-- ================= Billing =================
CREATE TABLE invoices (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_no    TEXT NOT NULL UNIQUE,
  patient_id    UUID NOT NULL REFERENCES patients(id),
  encounter_id  UUID REFERENCES encounters(id),
  status        TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','issued','paid','void')),
  currency      TEXT NOT NULL DEFAULT 'INR' CHECK (char_length(currency) = 3),
  issued_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE invoice_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   UUID NOT NULL REFERENCES invoices(id),
  description  TEXT NOT NULL,
  quantity     INTEGER NOT NULL CHECK (quantity > 0),
  unit_price   NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0)
);

-- total is always calculated, never stored twice
CREATE VIEW invoice_totals AS
SELECT i.id AS invoice_id,
       COALESCE(SUM(it.quantity * it.unit_price), 0)::NUMERIC(12,2) AS total_amount
FROM invoices i
LEFT JOIN invoice_items it ON it.invoice_id = i.id
GROUP BY i.id;

-- ================= Consent =================
CREATE TABLE consents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id    UUID NOT NULL REFERENCES patients(id),
  consent_type  TEXT NOT NULL
                CHECK (consent_type IN ('treatment','data_sharing','fhir_exchange','communication')),
  status        TEXT NOT NULL CHECK (status IN ('granted','revoked')),
  granted_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at    TIMESTAMPTZ,
  recorded_by   UUID REFERENCES users(id),
  CHECK ((status = 'granted' AND revoked_at IS NULL)
      OR (status = 'revoked' AND revoked_at IS NOT NULL))
);
-- only one active consent of each type per patient
CREATE UNIQUE INDEX one_active_consent ON consents (patient_id, consent_type)
  WHERE status = 'granted';

-- ================= Audit (append-only) =================
CREATE TABLE audit_logs (
  id             BIGSERIAL PRIMARY KEY,
  actor_user_id  UUID REFERENCES users(id),
  actor_role     TEXT,
  action         TEXT NOT NULL,      -- VIEW, CREATE, UPDATE, DENIED ...
  entity_type    TEXT NOT NULL,
  entity_id      TEXT,
  patient_id     UUID REFERENCES patients(id),
  request_id     TEXT,
  ip_address     TEXT,
  details        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION prevent_audit_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_change();

-- ================= Indexes =================
CREATE INDEX idx_appointments_patient ON appointments (patient_id, starts_at);
CREATE INDEX idx_appointments_doctor  ON appointments (doctor_id, starts_at);
CREATE INDEX idx_encounters_patient   ON encounters (patient_id);
CREATE INDEX idx_diagnoses_encounter  ON diagnoses (encounter_id);
CREATE INDEX idx_prescriptions_patient ON prescriptions (patient_id);
CREATE INDEX idx_lab_orders_patient   ON lab_orders (patient_id, status);
CREATE INDEX idx_lab_results_order    ON lab_results (lab_order_id);
CREATE INDEX idx_invoices_patient     ON invoices (patient_id);
CREATE INDEX idx_audit_patient        ON audit_logs (patient_id, created_at);
CREATE INDEX idx_audit_actor          ON audit_logs (actor_user_id, created_at);

INSERT INTO schema_migrations (version) VALUES ('001_initial_schema');
COMMIT;