import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX, validateBody } from '../../utils/validate.js';
import { parsePagination } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/db.js';
import { writeAudit } from '../audit/audit.service.js';

const COLUMNS = 'id, patient_id, doctor_id, department_id, starts_at, ends_at, status, reason, version, created_at';
const KEY_REGEX = /^[A-Za-z0-9_-]{8,100}$/;

const bookSchema = z.object({
  patient_id: z.string().regex(UUID_REGEX, 'Must be a UUID'),
  doctor_id: z.string().regex(UUID_REGEX, 'Must be a UUID'),
  starts_at: z.string().datetime({ offset: true }),   // e.g. 2027-01-04T10:00:00+05:30
  duration_minutes: z.number().int().min(15).max(120).default(30),
  reason: z.string().trim().max(500).optional(),
});

const listSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  doctor_id: z.string().regex(UUID_REGEX).optional(),
  status: z.enum(['scheduled', 'checked_in', 'completed', 'cancelled', 'no_show']).optional(),
});

const cancelSchema = z.object({ reason: z.string().trim().max(500).optional() });

// Which appointments each role may list
const SCOPE_SQL = {
  patient:      'p.user_id = $1::uuid',
  doctor:       's.user_id = $1::uuid',
  nurse:        'a.department_id = (SELECT department_id FROM staff WHERE user_id = $1::uuid)',
  receptionist: '$1::uuid IS NOT NULL',
  admin:        '$1::uuid IS NOT NULL',
};

async function findByKey(db, key) {
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM appointments WHERE idempotency_key = $1`, [key]);
  return rows[0];
}

function mapDbError(err) {
  if (err.code === '23P01' && err.constraint === 'no_doctor_double_booking') {
    return new AppError(409, 'SLOT_TAKEN', 'The doctor already has an appointment at this time');
  }
  if (err.code === '23P01' && err.constraint === 'no_patient_double_booking') {
    return new AppError(409, 'PATIENT_BUSY', 'The patient already has an appointment at this time');
  }
  return err;
}

export function createAppointmentsRouter() {
  const router = Router();
  router.use(authenticate);

  // ---------- Book ----------
  router.post('/', requireRole('receptionist', 'admin', 'patient'), validateBody(bookSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { patient_id, doctor_id, starts_at, duration_minutes, reason } = req.body;
    const key = req.get('idempotency-key') ?? null;
    if (key && !KEY_REGEX.test(key)) {
      throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8-100 letters, digits, - or _');
    }

    const start = new Date(starts_at);
    const end = new Date(start.getTime() + duration_minutes * 60000);
    if (start <= new Date()) throw new AppError(422, 'IN_PAST', 'Appointment time must be in the future');

    // Patients may only book for themselves
    if (req.user.role === 'patient') {
      const own = await db.query('SELECT 1 FROM patients WHERE id = $1 AND user_id = $2', [patient_id, req.user.id]);
      if (!own.rowCount) {
        await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'appointment', details: { reason: 'booking for another patient' } });
        throw new AppError(403, 'FORBIDDEN', 'Patients can only book appointments for themselves');
      }
    }

    // Same Idempotency-Key again -> return the first result, never a duplicate
    const replay = (existing) => {
      const same = existing.patient_id === patient_id && existing.doctor_id === doctor_id
        && new Date(existing.starts_at).getTime() === start.getTime();
      if (!same) throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used for a different request');
      return res.status(200).json({ data: existing, meta: { idempotent_replay: true } });
    };
    if (key) {
      const existing = await findByKey(db, key);
      if (existing) return replay(existing);
    }

    const patient = await db.query('SELECT 1 FROM patients WHERE id = $1', [patient_id]);
    if (!patient.rowCount) throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found');

    const doctor = await db.query(
      `SELECT s.department_id FROM staff s JOIN users u ON u.id = s.user_id
        WHERE s.id = $1 AND u.role = 'doctor' AND u.is_active`, [doctor_id]);
    if (!doctor.rowCount) throw new AppError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

    // Must fit fully inside one of the doctor's working blocks (doctor's time zone)
    const sched = await db.query(
      `SELECT EXISTS (
         SELECT 1 FROM provider_schedules ps
          WHERE ps.staff_id = $1
            AND ps.day_of_week = EXTRACT(DOW FROM ($2::timestamptz AT TIME ZONE ps.timezone))
            AND ($2::timestamptz AT TIME ZONE ps.timezone)::date = ($3::timestamptz AT TIME ZONE ps.timezone)::date
            AND ($2::timestamptz AT TIME ZONE ps.timezone)::time >= ps.start_time
            AND ($3::timestamptz AT TIME ZONE ps.timezone)::time <= ps.end_time
       ) AS ok`,
      [doctor_id, start.toISOString(), end.toISOString()],
    );
    if (!sched.rows[0].ok) throw new AppError(422, 'OUTSIDE_SCHEDULE', 'The doctor is not working at this time');

    try {
      const appointment = await withTransaction(db, async (client) => {
        const { rows } = await client.query(
          `INSERT INTO appointments
             (patient_id, doctor_id, department_id, starts_at, ends_at, reason, idempotency_key, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING ${COLUMNS}`,
          [patient_id, doctor_id, doctor.rows[0].department_id, start.toISOString(), end.toISOString(),
           reason ?? null, key, req.user.id],
        );
        await writeAudit(client, req, {
          action: 'CREATE', entityType: 'appointment', entityId: rows[0].id, patientId: patient_id,
        });
        return rows[0];
      });
      res.status(201).json({ data: appointment });
    } catch (err) {
      // Two requests with the same key at the same moment: the second one returns the first result
      if (err.code === '23505' && key) {
        const existing = await findByKey(db, key);
        if (existing) return replay(existing);
      }
      throw mapDbError(err);
    }
  });

  // ---------- List ----------
  router.get('/', requireRole('patient', 'doctor', 'nurse', 'receptionist', 'admin'), async (req, res) => {
    const db = req.app.locals.db;
    const f = listSchema.safeParse({ date: req.query.date, doctor_id: req.query.doctor_id, status: req.query.status });
    if (!f.success) {
      throw new AppError(400, 'INVALID_FILTER', 'Invalid filter',
        f.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
    }
    const { page, limit, offset } = parsePagination(req.query);

    const from = `FROM appointments a
                  JOIN patients p ON p.id = a.patient_id
                  JOIN staff s    ON s.id = a.doctor_id
                 WHERE ${SCOPE_SQL[req.user.role]}
                   AND ($2::date IS NULL OR (a.starts_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date)
                   AND ($3::uuid IS NULL OR a.doctor_id = $3::uuid)
                   AND ($4::text IS NULL OR a.status = $4::text)`;
    const params = [req.user.id, f.data.date ?? null, f.data.doctor_id ?? null, f.data.status ?? null];

    const count = await db.query(`SELECT count(*)::int AS n ${from}`, params);
    const { rows } = await db.query(
      `SELECT a.id, a.patient_id, p.first_name || ' ' || p.last_name AS patient_name,
              a.doctor_id, s.first_name || ' ' || s.last_name AS doctor_name,
              a.department_id, a.starts_at, a.ends_at, a.status, a.reason
         ${from}
        ORDER BY a.starts_at
        LIMIT $5 OFFSET $6`,
      [...params, limit, offset],
    );
    res.json({ data: rows, meta: { page, limit, total: count.rows[0].n } });
  });

  // ---------- Cancel ----------
  router.post('/:id/cancel', requireRole('patient', 'doctor', 'receptionist', 'admin'), validateBody(cancelSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) throw new AppError(400, 'INVALID_ID', 'Appointment id must be a UUID');

    const { rows } = await db.query(
      `SELECT a.id, a.status, a.patient_id, p.user_id AS patient_user_id, s.user_id AS doctor_user_id
         FROM appointments a
         JOIN patients p ON p.id = a.patient_id
         JOIN staff s    ON s.id = a.doctor_id
        WHERE a.id = $1`, [id]);
    const appt = rows[0];
    if (!appt) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');

    const { role, id: userId } = req.user;
    const allowed = role === 'receptionist' || role === 'admin'
      || (role === 'patient' && appt.patient_user_id === userId)
      || (role === 'doctor' && appt.doctor_user_id === userId);
    if (!allowed) {
      await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'appointment', entityId: id, patientId: appt.patient_id });
      throw new AppError(403, 'FORBIDDEN', 'You cannot cancel this appointment');
    }

    const updated = await withTransaction(db, async (client) => {
      const r = await client.query(
        `UPDATE appointments SET status = 'cancelled', updated_at = now(), version = version + 1
          WHERE id = $1 AND status IN ('scheduled', 'checked_in')
          RETURNING ${COLUMNS}`, [id]);
      if (!r.rowCount) throw new AppError(409, 'INVALID_STATE', `Appointment is already ${appt.status}`);
      await writeAudit(client, req, {
        action: 'CANCEL', entityType: 'appointment', entityId: id, patientId: appt.patient_id,
        details: { reason: req.body.reason ?? null },
      });
      return r.rows[0];
    });
    res.json({ data: updated });
  });

  return router;
}