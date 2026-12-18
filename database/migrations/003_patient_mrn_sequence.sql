-- 003: automatic medical record numbers for new patients
BEGIN;
CREATE SEQUENCE patient_mrn_seq START 1000;
INSERT INTO schema_migrations (version) VALUES ('003_patient_mrn_sequence');
COMMIT;