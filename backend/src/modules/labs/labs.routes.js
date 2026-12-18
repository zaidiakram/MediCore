import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { validateBody } from '../../utils/validate.js';
import { parsePagination } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/db.js';
import { getPatientAccess } from '../auth/access.policy.js';
import { writeAudit } from '../audit/audit.service.js';
import { checkId, loadEncounter, requireTreatingDoctor, requireOpen } from '../care/care.routes.js';

const STATUSES = ['ordered', 'sample_collected', 'in_progress', 'completed', 'cancelled'];

const orderSchema = z.object({
  test_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use a short test code, e.g. HGB'),
  test_name: z.string().trim().min(2).max(200),
});

const resultSchema = z.object({
  patient_mrn: z.string().trim().min(1).max(50),   // typed from the sample label
  value_numeric: z.number().optional(),
  value_text: z.string().trim().min(1).max(500).optional(),
  unit: z.string().trim().max(30).optional(),
  reference_low: z.number().optional(),
  reference_high: z.number().optional(),
})
  .refine((b) => b.value_numeric !== undefined || b.value_text !== undefined,
    { message: 'value_numeric or value_text is required', path: ['value_numeric'] })
  .refine((b) => b.reference_low === undefined || b.reference_high === undefined || b.reference_low <= b.reference_high,
    { message: 'reference_low must be less than or equal to reference_high', path: ['reference_low'] });

// Simple synthetic flag rule (operational only, not clinical advice)
function computeFlag(value, low, high) {
  if (value === undefined || low === undefined || high === undefined) return null;
  const width = high - low;
  if (value < low - width || value > high + width) return 'critical';
  if (value < low) return 'low';
  if (value > high) return 'high';
  return 'normal';
}

async function loadOrder(db, id, lock = false) {
  const { rows } = await db.query(
    `SELECT o.id, o.status, o.patient_id, o.encounter_id, o.test_code, o.test_name, p.mrn,
            s.user_id AS ordered_by_user_id
       FROM lab_orders o
       JOIN patients p ON p.id = o.patient_id
       JOIN staff s    ON s.id = o.ordered_by
      WHERE o.id = $1 ${lock ? 'FOR UPDATE OF o' : ''}`, [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Lab order not found');
  return rows[0];
}

// Move a lab order from one status to the next (locked row, audited)
async function moveOrder(req, id, from, to, action) {
  return withTransaction(req.app.locals.db, async (client) => {
    const o = await loadOrder(client, id, true);
    if (!from.includes(o.status)) {
      throw new AppError(409, 'INVALID_TRANSITION', `Lab order is ${o.status}, expected ${from.join(' or ')}`);
    }
    const u = await client.query(
      `UPDATE lab_orders SET status = $2 WHERE id = $1
       RETURNING id, test_code, test_name, status, ordered_at, completed_at`, [id, to]);
    await writeAudit(client, req, {
      action, entityType: 'lab_order', entityId: id, patientId: o.patient_id, details: { from: o.status, to },
    });
    return u.rows[0];
  });
}

export function createLabsRouter() {
  const r = Router();

  // Doctor orders a test during an open encounter
  r.post('/encounters/:id/lab-orders', authenticate, requireRole('doctor'), validateBody(orderSchema), async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Encounter');
    const enc = await loadEncounter(db, req.params.id);
    await requireTreatingDoctor(db, req, enc);

    const data = await withTransaction(db, async (client) => {
      requireOpen(await loadEncounter(client, enc.id, true));
      const ins = await client.query(
        `INSERT INTO lab_orders (encounter_id, patient_id, ordered_by, test_code, test_name)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, encounter_id, patient_id, test_code, test_name, status, ordered_at`,
        [enc.id, enc.patient_id, enc.doctor_id, req.body.test_code, req.body.test_name]);
      await writeAudit(client, req, { action: 'CREATE', entityType: 'lab_order', entityId: ins.rows[0].id, patientId: enc.patient_id });
      return ins.rows[0];
    });
    res.status(201).json({ data });
  });

  // Lab worklist (pending orders by default)
  r.get('/lab-orders', authenticate, requireRole('lab_technician'), async (req, res) => {
    const db = req.app.locals.db;
    const status = req.query.status;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw new AppError(400, 'INVALID_FILTER', `status must be one of: ${STATUSES.join(', ')}`);
    }
    const { page, limit, offset } = parsePagination(req.query);
    const where = `(($1::text IS NULL AND o.status IN ('ordered', 'sample_collected', 'in_progress')) OR o.status = $1::text)`;

    const count = await db.query(`SELECT count(*)::int AS n FROM lab_orders o WHERE ${where}`, [status ?? null]);
    const { rows } = await db.query(
      `SELECT o.id, o.test_code, o.test_name, o.status, o.ordered_at, p.mrn, p.first_name, p.last_name
         FROM lab_orders o JOIN patients p ON p.id = o.patient_id
        WHERE ${where}
        ORDER BY o.ordered_at
        LIMIT $2 OFFSET $3`, [status ?? null, limit, offset]);
    res.json({ data: rows, meta: { page, limit, total: count.rows[0].n } });
  });

  // One order with its result (full or lab scope only)
  r.get('/lab-orders/:id', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Lab order');
    const o = await loadOrder(db, req.params.id);
    const access = await getPatientAccess(db, req.user, o.patient_id);
    if (!access.allowed || !['full', 'lab'].includes(access.scope)) {
      await writeAudit(db, req, {
        action: 'ACCESS_DENIED', entityType: 'lab_order', entityId: o.id, patientId: o.patient_id, details: { reason: access.reason },
      });
      throw new AppError(403, 'FORBIDDEN', 'You are not allowed to view this lab order');
    }
    const result = await db.query(
      `SELECT id, value_numeric, value_text, unit, reference_low, reference_high, flag, resulted_at
         FROM lab_results WHERE lab_order_id = $1`, [o.id]);
    await writeAudit(db, req, { action: 'VIEW', entityType: 'lab_order', entityId: o.id, patientId: o.patient_id });
    res.json({
      data: { id: o.id, test_code: o.test_code, test_name: o.test_name, status: o.status, mrn: o.mrn, result: result.rows[0] ?? null },
    });
  });

  r.post('/lab-orders/:id/collect', authenticate, requireRole('lab_technician', 'nurse'), async (req, res) => {
    checkId(req.params.id, 'Lab order');
    res.json({ data: await moveOrder(req, req.params.id, ['ordered'], 'sample_collected', 'SAMPLE_COLLECTED') });
  });

  r.post('/lab-orders/:id/start', authenticate, requireRole('lab_technician'), async (req, res) => {
    checkId(req.params.id, 'Lab order');
    res.json({ data: await moveOrder(req, req.params.id, ['sample_collected'], 'in_progress', 'LAB_STARTED') });
  });

  r.post('/lab-orders/:id/cancel', authenticate, requireRole('doctor'), async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Lab order');
    const o = await loadOrder(db, req.params.id);
    if (o.ordered_by_user_id !== req.user.id) {
      await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'lab_order', entityId: o.id, patientId: o.patient_id });
      throw new AppError(403, 'FORBIDDEN', 'Only the ordering doctor can cancel this lab order');
    }
    res.json({ data: await moveOrder(req, o.id, ['ordered', 'sample_collected'], 'cancelled', 'CANCEL') });
  });

  // Enter result: in_progress -> completed, with patient MRN double-check
  r.post('/lab-orders/:id/results', authenticate, requireRole('lab_technician'), validateBody(resultSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    checkId(id, 'Lab order');
    const b = req.body;
    const o = await loadOrder(db, id);

    if (o.mrn !== b.patient_mrn) {
      await writeAudit(db, req, {
        action: 'LAB_PATIENT_MISMATCH', entityType: 'lab_order', entityId: id, patientId: o.patient_id,
        details: { given_mrn: b.patient_mrn },
      });
      throw new AppError(422, 'PATIENT_MISMATCH', 'MRN on the sample does not match this lab order. Result not saved.');
    }

    const flag = computeFlag(b.value_numeric, b.reference_low, b.reference_high);
    try {
      const data = await withTransaction(db, async (client) => {
        const locked = await loadOrder(client, id, true);
        if (locked.status !== 'in_progress') {
          throw new AppError(409, 'INVALID_TRANSITION', `Lab order is ${locked.status}; results need in_progress`);
        }
        const staff = await client.query('SELECT id FROM staff WHERE user_id = $1', [req.user.id]);
        if (!staff.rowCount) throw new AppError(403, 'FORBIDDEN', 'No staff profile for this user');

        const ins = await client.query(
          `INSERT INTO lab_results (lab_order_id, value_numeric, value_text, unit, reference_low, reference_high, flag, resulted_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, value_numeric, value_text, unit, reference_low, reference_high, flag, resulted_at`,
          [id, b.value_numeric ?? null, b.value_text ?? null, b.unit ?? null,
           b.reference_low ?? null, b.reference_high ?? null, flag, staff.rows[0].id]);
        await client.query(`UPDATE lab_orders SET status = 'completed', completed_at = now() WHERE id = $1`, [id]);
        await writeAudit(client, req, {
          action: 'RESULT_ENTERED', entityType: 'lab_order', entityId: id, patientId: o.patient_id, details: { flag },
        });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'RESULT_EXISTS', 'A result already exists for this lab order');
      throw err;
    }
  });

  return r;
}