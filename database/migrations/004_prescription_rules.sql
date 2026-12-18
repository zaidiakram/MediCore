-- 004: a patient cannot have the same medicine active twice
BEGIN;
CREATE UNIQUE INDEX one_active_prescription_per_medicine
  ON prescriptions (patient_id, lower(medication_name))
  WHERE status = 'active';
INSERT INTO schema_migrations (version) VALUES ('004_prescription_rules');
COMMIT;