import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX, validateBody } from '../../utils/validate.js';
import { withTransaction } from '../../utils/db.js';
import { getPatientAccess } from '../auth/access.policy.js';
import { writeAudit } from '../audit/audit.service.js';

const ICD10 = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/;

const startSchema = z.object({ appointment_id: z.string().regex(UUID_REGEX, 'Must be a UUID') });
const diagnosisSchema = z.object({
  code: z.string().trim().toUpperCase().regex(ICD10, 'Use an ICD-10 style code, e.g. R07.9'),
  description: z.string().trim().min(3).max(300),
});
const prescriptionSchema = z.object({
  medication_name: z.string().trim().min(2).max(200),
  dosage: z.string().trim().min(1).max(100),
  frequency: z.string().trim().min(1).max(100),
  duration_days: z.number().int().min(1).max(365),
});
const finishSchema = z.object({ notes: z.string().trim().max(5000).optional() });

export function checkId(id, what) {
  if (!UUID_REGEX.test(id)) throw new AppError(400, 'INVALID_ID', `${what} id must be a UUID`);
}

// Loads an encounter and its treating doctor. lock=true -> row is locked until the transaction ends.
export async function loadEncounter(db, id, lock = false) {
  const { rows } = await db.query(
    `SELECT e.id, e.status, e.patient_id, e.doctor_id, e.appointment_id, s.user_id AS doctor_user_id
       FROM encounters e JOIN staff s ON s.id = e.doctor_id
      WHERE e.id = $1 ${lock ? 'FOR UPDATE OF e' : ''}`, [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Encounter not found');
  return rows[0];
}

// Checked BEFORE any transaction, so the denied-audit row is never rolled back
export async function requireTreatingDoctor(db, req, enc) {
  if (req.user.role === 'doctor' && enc.doctor_user_id === req.user.id) return;
  await writeAudit(db, req, {
    action: 'ACCESS_DENIED', entityType: 'encounter', entityId: enc.id, patientId: enc.patient_id,
    details: { reason: 'not treating doctor' },
  });
  throw new AppError(403, 'FORBIDDEN', 'Only the treating doctor can do this');
}

export function requireOpen(enc) {
  if (enc.status !== 'in_progress') throw new AppError(409, 'ENCOUNTER_CLOSED', `Encounter is ${enc.status}`);
}

// Paths are full (/appointments/..., /encounters/...), router is mounted at /api/v1
export function createCareRouter() {
  const r = Router();

  // ---------- Check-in: scheduled -> checked_in ----------
  r.post('/appointments/:id/check-in', authenticate, requireRole('receptionist', 'nurse', 'admin'), async (req, res) => {
    const { id } = req.params;
    checkId(id, 'Appointment');
    const data = await withTransaction(req.app.locals.db, async (client) => {
      const u = await client.query(
        `UPDATE appointments SET status = 'checked_in', updated_at = now(), version = version + 1
          WHERE id = $1 AND status = 'scheduled'
          RETURNING id, patient_id, status`, [id]);
      if (!u.rowCount) {
        const cur = await client.query('SELECT status FROM appointments WHERE id = $1', [id]);
        if (!cur.rowCount) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
        throw new AppError(409, 'INVALID_TRANSITION', `Cannot check in an appointment that is ${cur.rows[0].status}`);
      }
      await writeAudit(client, req, { action: 'CHECK_IN', entityType: 'appointment', entityId: id, patientId: u.rows[0].patient_id });
      return u.rows[0];
    });
    res.json({ data });
  });

  // ---------- Start encounter ----------
  r.post('/encounters', authenticate, requireRole('doctor'), validateBody(startSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { rows } = await db.query(
      `SELECT a.id, a.status, a.patient_id, a.doctor_id, s.user_id AS doctor_user_id
         FROM appointments a JOIN staff s ON s.id = a.doctor_id WHERE a.id = $1`, [req.body.appointment_id]);
    const appt = rows[0];
    if (!appt) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');

    if (appt.doctor_user_id !== req.user.id) {
      await writeAudit(db, req, {
        action: 'ACCESS_DENIED', entityType: 'appointment', entityId: appt.id, patientId: appt.patient_id,
        details: { reason: 'not this doctor appointment' },
      });
      throw new AppError(403, 'FORBIDDEN', 'You can only start encounters for your own appointments');
    }

    const access = await getPatientAccess(db, req.user, appt.patient_id);
    if (!access.allowed) throw new AppError(403, 'CONSENT_REQUIRED', 'Patient has no active treatment consent');

    if (appt.status !== 'checked_in') throw new AppError(409, 'NOT_CHECKED_IN', 'Patient must be checked in first');

    try {
      const data = await withTransaction(db, async (client) => {
        const ins = await client.query(
          `INSERT INTO encounters (appointment_id, patient_id, doctor_id, status)
           VALUES ($1, $2, $3, 'in_progress')
           RETURNING id, appointment_id, patient_id, doctor_id, status, started_at`,
          [appt.id, appt.patient_id, appt.doctor_id]);
        await writeAudit(client, req, { action: 'CREATE', entityType: 'encounter', entityId: ins.rows[0].id, patientId: appt.patient_id });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'ENCOUNTER_EXISTS', 'An encounter already exists for this appointment');
      throw err;
    }
  });

  // ---------- View encounter (full clinical access only) ----------
  r.get('/encounters/:id', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Encounter');
    const enc = await loadEncounter(db, req.params.id);

    const access = await getPatientAccess(db, req.user, enc.patient_id);
    if (!access.allowed || access.scope !== 'full') {
      await writeAudit(db, req, {
        action: 'ACCESS_DENIED', entityType: 'encounter', entityId: enc.id, patientId: enc.patient_id,
        details: { reason: access.reason },
      });
      throw new AppError(403, 'FORBIDDEN', 'You are not allowed to view this encounter');
    }

    const [e, d, p] = await Promise.all([
      db.query(`SELECT id, appointment_id, patient_id, doctor_id, status, started_at, ended_at, notes FROM encounters WHERE id = $1`, [enc.id]),
      db.query(`SELECT id, code, description, created_at FROM diagnoses WHERE encounter_id = $1 ORDER BY created_at`, [enc.id]),
      db.query(`SELECT id, medication_name, dosage, frequency, duration_days, status, created_at
                  FROM prescriptions WHERE encounter_id = $1 ORDER BY created_at`, [enc.id]),
    ]);
    await writeAudit(db, req, { action: 'VIEW', entityType: 'encounter', entityId: enc.id, patientId: enc.patient_id });
    res.json({ data: { ...e.rows[0], diagnoses: d.rows, prescriptions: p.rows } });
  });

  // ---------- Add diagnosis ----------
  r.post('/encounters/:id/diagnoses', authenticate, requireRole('doctor'), validateBody(diagnosisSchema), async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Encounter');
    const enc = await loadEncounter(db, req.params.id);
    await requireTreatingDoctor(db, req, enc);

    const data = await withTransaction(db, async (client) => {
      requireOpen(await loadEncounter(client, enc.id, true));
      const ins = await client.query(
        `INSERT INTO diagnoses (encounter_id, code, description, recorded_by)
         VALUES ($1, $2, $3, $4) RETURNING id, encounter_id, code, description, created_at`,
        [enc.id, req.body.code, req.body.description, enc.doctor_id]);
      await writeAudit(client, req, { action: 'CREATE', entityType: 'diagnosis', entityId: ins.rows[0].id, patientId: enc.patient_id });
      return ins.rows[0];
    });
    res.status(201).json({ data });
  });

  // ---------- Add prescription ----------
  r.post('/encounters/:id/prescriptions', authenticate, requireRole('doctor'), validateBody(prescriptionSchema), async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Encounter');
    const enc = await loadEncounter(db, req.params.id);
    await requireTreatingDoctor(db, req, enc);
    const b = req.body;

    try {
      const data = await withTransaction(db, async (client) => {
        requireOpen(await loadEncounter(client, enc.id, true));
        const ins = await client.query(
          `INSERT INTO prescriptions (encounter_id, patient_id, prescribed_by, medication_name, dosage, frequency, duration_days, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
           RETURNING id, encounter_id, medication_name, dosage, frequency, duration_days, status, created_at`,
          [enc.id, enc.patient_id, enc.doctor_id, b.medication_name, b.dosage, b.frequency, b.duration_days]);
        await writeAudit(client, req, { action: 'CREATE', entityType: 'prescription', entityId: ins.rows[0].id, patientId: enc.patient_id });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') {
        throw new AppError(409, 'DUPLICATE_PRESCRIPTION', 'This medicine is already active for the patient');
      }
      throw err;
    }
  });

  // ---------- Finish encounter: in_progress -> finished, appointment -> completed ----------
  r.post('/encounters/:id/finish', authenticate, requireRole('doctor'), validateBody(finishSchema), async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Encounter');
    const enc = await loadEncounter(db, req.params.id);
    await requireTreatingDoctor(db, req, enc);

    const data = await withTransaction(db, async (client) => {
      const locked = await loadEncounter(client, enc.id, true);
      requireOpen(locked);
      const d = await client.query('SELECT count(*)::int AS n FROM diagnoses WHERE encounter_id = $1', [enc.id]);
      if (!d.rows[0].n) throw new AppError(422, 'DIAGNOSIS_REQUIRED', 'Add at least one diagnosis before finishing');

      const u = await client.query(
        `UPDATE encounters SET status = 'finished', ended_at = now(), notes = COALESCE($2, notes)
          WHERE id = $1 RETURNING id, appointment_id, status, started_at, ended_at`,
        [enc.id, req.body.notes ?? null]);
      if (locked.appointment_id) {
        await client.query(
          `UPDATE appointments SET status = 'completed', updated_at = now(), version = version + 1
            WHERE id = $1 AND status = 'checked_in'`, [locked.appointment_id]);
      }
      await writeAudit(client, req, { action: 'FINISH', entityType: 'encounter', entityId: enc.id, patientId: enc.patient_id });
      return u.rows[0];
    });
    res.json({ data });
  });

  // ---------- Cancel prescription: active -> cancelled ----------
  r.post('/prescriptions/:id/cancel', authenticate, requireRole('doctor'), async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    checkId(id, 'Prescription');
    const { rows } = await db.query(
      `SELECT pr.id, pr.patient_id, s.user_id AS prescriber_user_id
         FROM prescriptions pr JOIN staff s ON s.id = pr.prescribed_by WHERE pr.id = $1`, [id]);
    const rx = rows[0];
    if (!rx) throw new AppError(404, 'NOT_FOUND', 'Prescription not found');
    if (rx.prescriber_user_id !== req.user.id) {
      await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'prescription', entityId: id, patientId: rx.patient_id });
      throw new AppError(403, 'FORBIDDEN', 'Only the prescribing doctor can cancel this prescription');
    }

    const data = await withTransaction(db, async (client) => {
      const u = await client.query(
        `UPDATE prescriptions SET status = 'cancelled' WHERE id = $1 AND status IN ('draft', 'active')
         RETURNING id, medication_name, status`, [id]);
      if (!u.rowCount) throw new AppError(409, 'INVALID_TRANSITION', 'Prescription is already completed or cancelled');
      await writeAudit(client, req, { action: 'CANCEL', entityType: 'prescription', entityId: id, patientId: rx.patient_id });
      return u.rows[0];
    });
    res.json({ data });
  });

  return r;
}