import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX, validateBody } from '../../utils/validate.js';
import { parsePagination } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/db.js';
import { writeAudit } from '../audit/audit.service.js';
import { checkId } from '../care/care.routes.js';

const STATUSES = ['waiting', 'offered', 'booked', 'removed'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const addSchema = z.object({
  patient_id: z.string().regex(UUID_REGEX, 'Must be a UUID'),
  doctor_id: z.string().regex(UUID_REGEX, 'Must be a UUID'),
  preferred_date: z.string().regex(DATE, 'Use format YYYY-MM-DD').refine((d) => !Number.isNaN(Date.parse(d)), 'Invalid date'),
});

// Today's date in India (hospital time zone)
const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function createWaitlistRouter() {
  const r = Router();

  r.post('/waitlist', authenticate, requireRole('receptionist', 'admin', 'patient'), validateBody(addSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { patient_id, doctor_id, preferred_date } = req.body;
    if (preferred_date < todayIST()) throw new AppError(422, 'IN_PAST', 'Preferred date cannot be in the past');

    if (req.user.role === 'patient') {
      const own = await db.query('SELECT 1 FROM patients WHERE id = $1 AND user_id = $2', [patient_id, req.user.id]);
      if (!own.rowCount) {
        await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'waitlist', details: { reason: 'adding another patient' } });
        throw new AppError(403, 'FORBIDDEN', 'Patients can only add themselves to the waiting list');
      }
    }

    const patient = await db.query('SELECT 1 FROM patients WHERE id = $1', [patient_id]);
    if (!patient.rowCount) throw new AppError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    const doctor = await db.query(
      `SELECT 1 FROM staff s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND u.role = 'doctor' AND u.is_active`, [doctor_id]);
    if (!doctor.rowCount) throw new AppError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

    try {
      const data = await withTransaction(db, async (client) => {
        const ins = await client.query(
          `INSERT INTO waitlist_entries (patient_id, doctor_id, preferred_date, created_by)
           VALUES ($1, $2, $3, $4)
           RETURNING id, patient_id, doctor_id, preferred_date, status, created_at`,
          [patient_id, doctor_id, preferred_date, req.user.id]);
        await writeAudit(client, req, { action: 'CREATE', entityType: 'waitlist', entityId: ins.rows[0].id, patientId: patient_id });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'ALREADY_WAITING', 'Patient is already on this waiting list');
      throw err;
    }
  });

  r.get('/waitlist', authenticate, requireRole('receptionist', 'admin'), async (req, res) => {
    const db = req.app.locals.db;
    const { doctor_id: doctorId, date, status } = req.query;
    if (doctorId !== undefined && !UUID_REGEX.test(doctorId)) throw new AppError(400, 'INVALID_FILTER', 'doctor_id must be a UUID');
    if (date !== undefined && !DATE.test(date)) throw new AppError(400, 'INVALID_FILTER', 'date must be YYYY-MM-DD');
    if (status !== undefined && !STATUSES.includes(status)) throw new AppError(400, 'INVALID_FILTER', `status must be one of: ${STATUSES.join(', ')}`);
    const { page, limit, offset } = parsePagination(req.query);

    const where = `($1::uuid IS NULL OR w.doctor_id = $1::uuid)
               AND ($2::date IS NULL OR w.preferred_date = $2::date)
               AND ($3::text IS NULL OR w.status = $3::text)`;
    const params = [doctorId ?? null, date ?? null, status ?? null];
    const count = await db.query(`SELECT count(*)::int AS n FROM waitlist_entries w WHERE ${where}`, params);
    const { rows } = await db.query(
      `SELECT w.id, w.patient_id, p.first_name || ' ' || p.last_name AS patient_name, w.doctor_id,
              w.preferred_date, w.status, w.offered_slot, w.created_at
         FROM waitlist_entries w JOIN patients p ON p.id = w.patient_id
        WHERE ${where}
        ORDER BY w.preferred_date, w.created_at, w.id
        LIMIT $4 OFFSET $5`, [...params, limit, offset]);
    res.json({ data: rows, meta: { page, limit, total: count.rows[0].n } });
  });

  r.post('/waitlist/:id/remove', authenticate, requireRole('receptionist', 'admin', 'patient'), async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    checkId(id, 'Waitlist entry');
    const { rows } = await db.query(
      `SELECT w.id, w.patient_id, p.user_id AS patient_user_id
         FROM waitlist_entries w JOIN patients p ON p.id = w.patient_id WHERE w.id = $1`, [id]);
    const entry = rows[0];
    if (!entry) throw new AppError(404, 'NOT_FOUND', 'Waitlist entry not found');
    if (req.user.role === 'patient' && entry.patient_user_id !== req.user.id) {
      await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'waitlist', entityId: id, patientId: entry.patient_id });
      throw new AppError(403, 'FORBIDDEN', 'You cannot remove this entry');
    }

    const data = await withTransaction(db, async (client) => {
      const u = await client.query(
        `UPDATE waitlist_entries SET status = 'removed' WHERE id = $1 AND status IN ('waiting', 'offered')
         RETURNING id, status`, [id]);
      if (!u.rowCount) throw new AppError(409, 'INVALID_TRANSITION', 'Entry is already booked or removed');
      await writeAudit(client, req, { action: 'REMOVE', entityType: 'waitlist', entityId: id, patientId: entry.patient_id });
      return u.rows[0];
    });
    res.json({ data });
  });

  return r;
}