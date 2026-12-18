-- Synthetic demo data only. Demo password for every user: Password@123 (local use only)
BEGIN;

INSERT INTO departments (id, name) VALUES
 ('10000000-0000-0000-0000-000000000001', 'General Medicine'),
 ('10000000-0000-0000-0000-000000000002', 'Cardiology'),
 ('10000000-0000-0000-0000-000000000003', 'Laboratory');

INSERT INTO users (id, email, password_hash, role) VALUES
 ('20000000-0000-0000-0000-000000000001', 'admin@medicore.test',          crypt('Password@123', gen_salt('bf', 10)), 'admin'),
 ('20000000-0000-0000-0000-000000000002', 'reception@medicore.test',      crypt('Password@123', gen_salt('bf', 10)), 'receptionist'),
 ('20000000-0000-0000-0000-000000000003', 'dr.mehta@medicore.test',       crypt('Password@123', gen_salt('bf', 10)), 'doctor'),
 ('20000000-0000-0000-0000-000000000004', 'dr.khan@medicore.test',        crypt('Password@123', gen_salt('bf', 10)), 'doctor'),
 ('20000000-0000-0000-0000-000000000005', 'nurse.rao@medicore.test',      crypt('Password@123', gen_salt('bf', 10)), 'nurse'),
 ('20000000-0000-0000-0000-000000000006', 'lab.singh@medicore.test',      crypt('Password@123', gen_salt('bf', 10)), 'lab_technician'),
 ('20000000-0000-0000-0000-000000000007', 'billing.das@medicore.test',    crypt('Password@123', gen_salt('bf', 10)), 'billing_officer'),
 ('20000000-0000-0000-0000-000000000008', 'patient.aarav@medicore.test',  crypt('Password@123', gen_salt('bf', 10)), 'patient'),
 ('20000000-0000-0000-0000-000000000009', 'patient.sara@medicore.test',   crypt('Password@123', gen_salt('bf', 10)), 'patient');

INSERT INTO staff (id, user_id, department_id, first_name, last_name, specialty, license_no) VALUES
 ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', NULL, 'Priya', 'Nair', NULL, NULL),
 ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Anil', 'Mehta', 'General Physician', 'DOC-1001'),
 ('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'Fatima', 'Khan', 'Cardiologist', 'DOC-1002'),
 ('30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'Kavya', 'Rao', 'Nursing', 'NUR-2001'),
 ('30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000003', 'Harpreet', 'Singh', 'Pathology Lab', 'LAB-3001'),
 ('30000000-0000-0000-0000-000000000006', '20000000-0000-0000-0000-000000000007', NULL, 'Amit', 'Das', NULL, NULL);

INSERT INTO patients (id, user_id, mrn, first_name, last_name, date_of_birth, gender, phone, email) VALUES
 ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000008', 'MRN-0001', 'Aarav', 'Sharma', '1990-05-14', 'male',   '+910000000001', 'patient.aarav@medicore.test'),
 ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000009', 'MRN-0002', 'Sara',  'Iyer',   '1985-11-02', 'female', '+910000000002', 'patient.sara@medicore.test'),
 ('40000000-0000-0000-0000-000000000003', NULL,                                   'MRN-0003', 'Rohan', 'Verma',  '1972-03-21', 'male',   '+910000000003', NULL);

-- Dr Mehta: Mon-Fri 09:00-13:00, Dr Khan: Mon-Fri 14:00-18:00
INSERT INTO provider_schedules (staff_id, day_of_week, start_time, end_time)
SELECT '30000000-0000-0000-0000-000000000002', d, '09:00', '13:00' FROM generate_series(1,5) d;
INSERT INTO provider_schedules (staff_id, day_of_week, start_time, end_time)
SELECT '30000000-0000-0000-0000-000000000003', d, '14:00', '18:00' FROM generate_series(1,5) d;

INSERT INTO appointments (id, patient_id, doctor_id, department_id, starts_at, ends_at, status, reason, created_by) VALUES
 ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  '2027-01-04 09:00+05:30', '2027-01-04 09:30+05:30', 'scheduled', 'Routine check-up', '20000000-0000-0000-0000-000000000002'),
 ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
  '2027-01-04 09:30+05:30', '2027-01-04 10:00+05:30', 'scheduled', 'Follow-up', '20000000-0000-0000-0000-000000000002'),
 ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002',
  '2026-12-10 14:00+05:30', '2026-12-10 14:30+05:30', 'completed', 'Chest discomfort', '20000000-0000-0000-0000-000000000002');

INSERT INTO encounters (id, appointment_id, patient_id, doctor_id, status, started_at, ended_at, notes) VALUES
 ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000003',
  '30000000-0000-0000-0000-000000000003', 'finished', '2026-12-10 14:00+05:30', '2026-12-10 14:25+05:30', 'Synthetic encounter note.');

INSERT INTO diagnoses (encounter_id, code, description, recorded_by) VALUES
 ('60000000-0000-0000-0000-000000000001', 'R07.9', 'Chest pain, unspecified (synthetic)', '30000000-0000-0000-0000-000000000003');

INSERT INTO prescriptions (encounter_id, patient_id, prescribed_by, medication_name, dosage, frequency, duration_days) VALUES
 ('60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-000000000003',
  'Synthetic Med A', '1 tablet', 'Once daily', 7);

INSERT INTO lab_orders (id, encounter_id, patient_id, ordered_by, test_code, test_name, status, ordered_at, completed_at) VALUES
 ('70000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003',
  '30000000-0000-0000-0000-000000000003', 'HGB', 'Hemoglobin', 'completed', '2026-12-10 14:20+05:30', '2026-12-10 18:00+05:30');

INSERT INTO lab_results (lab_order_id, value_numeric, unit, reference_low, reference_high, flag, resulted_by, resulted_at) VALUES
 ('70000000-0000-0000-0000-000000000001', 13.8, 'g/dL', 13.0, 17.0, 'normal', '30000000-0000-0000-0000-000000000005', '2026-12-10 18:00+05:30');

INSERT INTO invoices (id, invoice_no, patient_id, encounter_id, status, issued_at) VALUES
 ('80000000-0000-0000-0000-000000000001', 'INV-2026-0001', '40000000-0000-0000-0000-000000000003',
  '60000000-0000-0000-0000-000000000001', 'issued', '2026-12-10 18:30+05:30');

INSERT INTO invoice_items (invoice_id, description, quantity, unit_price) VALUES
 ('80000000-0000-0000-0000-000000000001', 'Cardiology consultation', 1, 800.00),
 ('80000000-0000-0000-0000-000000000001', 'Hemoglobin test',         1, 300.00);

INSERT INTO consents (patient_id, consent_type, status, granted_at, revoked_at, recorded_by) VALUES
 ('40000000-0000-0000-0000-000000000001', 'treatment',     'granted', now(), NULL, '20000000-0000-0000-0000-000000000002'),
 ('40000000-0000-0000-0000-000000000001', 'data_sharing',  'granted', now(), NULL, '20000000-0000-0000-0000-000000000002'),
 ('40000000-0000-0000-0000-000000000002', 'treatment',     'granted', now(), NULL, '20000000-0000-0000-0000-000000000002'),
 ('40000000-0000-0000-0000-000000000003', 'treatment',     'granted', now(), NULL, '20000000-0000-0000-0000-000000000002'),
 ('40000000-0000-0000-0000-000000000003', 'fhir_exchange', 'revoked', now() - interval '1 day', now(), '20000000-0000-0000-0000-000000000002');

INSERT INTO audit_logs (actor_user_id, actor_role, action, entity_type, details) VALUES
 ('20000000-0000-0000-0000-000000000001', 'admin', 'SEED', 'database', '{"note": "demo data loaded"}');

COMMIT;