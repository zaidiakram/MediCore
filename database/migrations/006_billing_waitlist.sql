-- 006: invoice numbers, payments (sandbox), waiting list
BEGIN;

CREATE SEQUENCE invoice_no_seq START 1000;

-- one non-void invoice per encounter
CREATE UNIQUE INDEX one_open_invoice_per_encounter ON invoices (encounter_id)
  WHERE status <> 'void' AND encounter_id IS NOT NULL;

CREATE TABLE payments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id       UUID NOT NULL UNIQUE REFERENCES invoices(id),   -- one full payment per invoice
  amount           NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method           TEXT NOT NULL CHECK (method IN ('cash','card_sandbox','upi_sandbox')),
  reference        TEXT,
  idempotency_key  TEXT NOT NULL UNIQUE,
  received_by      UUID REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE waitlist_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      UUID NOT NULL REFERENCES patients(id),
  doctor_id       UUID NOT NULL REFERENCES staff(id),
  preferred_date  DATE NOT NULL,
  status          TEXT NOT NULL DEFAULT 'waiting'
                  CHECK (status IN ('waiting','offered','booked','removed')),
  offered_slot    TIMESTAMPTZ,
  offered_at      TIMESTAMPTZ,
  created_by      UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_active_waitlist_entry ON waitlist_entries (patient_id, doctor_id, preferred_date)
  WHERE status IN ('waiting','offered');
CREATE INDEX idx_waitlist_doctor_date ON waitlist_entries (doctor_id, preferred_date, status, created_at);

-- Cancelled appointment -> offer the slot to the first waiting patient (same doctor, same day).
-- New appointment -> mark that patient's waiting entry as booked.
CREATE FUNCTION waitlist_on_appointment_change() RETURNS trigger AS $$
DECLARE
  appt_day DATE := (NEW.starts_at AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE waitlist_entries SET status = 'booked'
     WHERE patient_id = NEW.patient_id AND doctor_id = NEW.doctor_id
       AND preferred_date = appt_day AND status IN ('waiting','offered');
  ELSIF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
    UPDATE waitlist_entries SET status = 'offered', offered_slot = NEW.starts_at, offered_at = now()
     WHERE id = (SELECT id FROM waitlist_entries
                  WHERE doctor_id = NEW.doctor_id AND preferred_date = appt_day AND status = 'waiting'
                  ORDER BY created_at, id
                  LIMIT 1
                  FOR UPDATE SKIP LOCKED);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER appointments_waitlist
  AFTER INSERT OR UPDATE OF status ON appointments
  FOR EACH ROW EXECUTE FUNCTION waitlist_on_appointment_change();

INSERT INTO schema_migrations (version) VALUES ('006_billing_waitlist');
COMMIT;