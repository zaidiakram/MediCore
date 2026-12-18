import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX } from '../../utils/validate.js';

const SLOT_MINUTES = 30;

// authenticate is added per route, so unknown /api/v1 routes still return 404
export function createStaffRouter() {
  const router = Router();

  router.get('/departments', authenticate, async (req, res) => {
    const { rows } = await req.app.locals.db.query('SELECT id, name FROM departments ORDER BY name');
    res.json({ data: rows });
  });

  router.get('/doctors', authenticate, async (req, res) => {
    const dept = typeof req.query.department_id === 'string' ? req.query.department_id : null;
    if (dept && !UUID_REGEX.test(dept)) throw new AppError(400, 'INVALID_FILTER', 'department_id must be a UUID');
    const { rows } = await req.app.locals.db.query(
      `SELECT s.id, s.first_name, s.last_name, s.specialty, s.department_id, d.name AS department_name
         FROM staff s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN departments d ON d.id = s.department_id
        WHERE u.role = 'doctor' AND u.is_active AND ($1::uuid IS NULL OR s.department_id = $1::uuid)
        ORDER BY s.last_name, s.first_name`,
      [dept],
    );
    res.json({ data: rows });
  });

  // Free 30-minute slots for one doctor on one date (in the doctor's time zone)
  router.get('/doctors/:id/availability', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    const date = req.query.date;
    if (!UUID_REGEX.test(id)) throw new AppError(400, 'INVALID_ID', 'Doctor id must be a UUID');
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new AppError(400, 'INVALID_DATE', 'date is required in format YYYY-MM-DD');
    }

    const doctor = await db.query(
      `SELECT s.id FROM staff s JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND u.role = 'doctor' AND u.is_active`, [id]);
    if (!doctor.rowCount) throw new AppError(404, 'NOT_FOUND', 'Doctor not found');

    const { rows } = await db.query(
      `SELECT to_char(slot.start_at AT TIME ZONE ps.timezone, 'HH24:MI') AS local_time,
              slot.start_at AS starts_at,
              slot.start_at + make_interval(mins => $3::int) AS ends_at,
              ps.timezone
         FROM provider_schedules ps
         CROSS JOIN LATERAL generate_series(
              ($2::date + ps.start_time) AT TIME ZONE ps.timezone,
              ($2::date + ps.end_time) AT TIME ZONE ps.timezone - make_interval(mins => $3::int),
              make_interval(mins => $3::int)) AS slot(start_at)
        WHERE ps.staff_id = $1
          AND ps.day_of_week = EXTRACT(DOW FROM $2::date)
          AND slot.start_at > now()
          AND NOT EXISTS (
                SELECT 1 FROM appointments a
                 WHERE a.doctor_id = ps.staff_id
                   AND a.status IN ('scheduled', 'checked_in')
                   AND tstzrange(a.starts_at, a.ends_at, '[)')
                    && tstzrange(slot.start_at, slot.start_at + make_interval(mins => $3::int), '[)'))
        ORDER BY slot.start_at`,
      [id, date, SLOT_MINUTES],
    );
    res.json({ data: rows, meta: { date, slot_minutes: SLOT_MINUTES } });
  });

  return router;
}