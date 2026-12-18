import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX, validateBody } from '../../utils/validate.js';
import { parsePagination } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/db.js';
import { getPatientAccess } from '../auth/access.policy.js';
import { writeAudit } from '../audit/audit.service.js';

// Which columns each access scope may see
const FIELDS = {
  full:         ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender', 'phone', 'email', 'address'],
  demographics: ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender', 'phone', 'email'],
  lab:          ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender'],
  billing:      ['id', 'mrn', 'first_name', 'last_name'],
};

const registerSchema = z.object({
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  date_of_birth: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use format YYYY-MM-DD')
    .refine((d) => !Number.isNaN(Date.parse(d)) && d > '1900-01-01' && new Date(d) <= new Date(), 'Invalid date of birth'),
  gender: z.enum(['male', 'female', 'other', 'unknown']).default('unknown'),
  phone: z.string().trim().regex(/^\+?[0-9]{7,15}$/, 'Phone must be 7-15 digits').optional(),
  email: z.string().trim().toLowerCase().email().max(254).optional(),
  address: z.string().trim().max(500).optional(),
  treatment_consent: z.boolean().default(false),
});

const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');

export function createPatientsRouter() {
  const router = Router();
  router.use(authenticate);

  // Register: patient + consent + audit in ONE transaction
  router.post('/', requireRole('receptionist', 'admin'), validateBody(registerSchema), async (req, res) => {
    const b = req.body;
    const patient = await withTransaction(req.app.locals.db, async (client) => {
      const { rows } = await client.query(
        `INSERT INTO patients (mrn, first_name, last_name, date_of_birth, gender, phone, email, address)
         VALUES ('MRN-' || lpad(nextval('patient_mrn_seq')::text, 6, '0'), $1, $2, $3, $4, $5, $6, $7)
         RETURNING ${FIELDS.full.join(', ')}`,
        [b.first_name, b.last_name, b.date_of_birth, b.gender, b.phone ?? null, b.email ?? null, b.address ?? null],
      );
      const p = rows[0];
      if (b.treatment_consent) {
        await client.query(
          `INSERT INTO consents (patient_id, consent_type, status, recorded_by) VALUES ($1, 'treatment', 'granted', $2)`,
          [p.id, req.user.id],
        );
      }
      await writeAudit(client, req, {
        action: 'CREATE', entityType: 'patient', entityId: p.id, patientId: p.id,
        details: { treatment_consent: b.treatment_consent },
      });
      return p;
    });
    res.status(201).json({ data: patient });
  });

  // List + search (front desk only, demographics only)
  router.get('/', requireRole('receptionist', 'admin'), async (req, res) => {
    const db = req.app.locals.db;
    const { page, limit, offset } = parsePagination(req.query);
    const raw = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const search = raw ? `%${escapeLike(raw)}%` : null;
    const where = '($1::text IS NULL OR first_name ILIKE $1 OR last_name ILIKE $1 OR mrn ILIKE $1)';

    const count = await db.query(`SELECT count(*)::int AS n FROM patients WHERE ${where}`, [search]);
    const { rows } = await db.query(
      `SELECT ${FIELDS.demographics.join(', ')} FROM patients WHERE ${where}
        ORDER BY last_name, first_name, id LIMIT $2 OFFSET $3`,
      [search, limit, offset],
    );
    await writeAudit(db, req, { action: 'LIST', entityType: 'patient', details: { search: Boolean(search), page } });
    res.json({ data: rows, meta: { page, limit, total: count.rows[0].n } });
  });

  // One patient: record-level access check + audit
  router.get('/:id', async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) throw new AppError(400, 'INVALID_ID', 'Patient id must be a UUID');

    const access = await getPatientAccess(db, req.user, id);
    if (!access.exists) throw new AppError(404, 'NOT_FOUND', 'Patient not found');

    if (!access.allowed) {
      await writeAudit(db, req, {
        action: 'ACCESS_DENIED', entityType: 'patient', entityId: id, patientId: id, details: { reason: access.reason },
      });
      throw new AppError(403, 'FORBIDDEN', 'You are not allowed to view this patient record');
    }

    const { rows } = await db.query(`SELECT ${FIELDS[access.scope].join(', ')} FROM patients WHERE id = $1`, [id]);
    await writeAudit(db, req, {
      action: 'VIEW', entityType: 'patient', entityId: id, patientId: id, details: { scope: access.scope },
    });
    res.json({ data: rows[0], meta: { accessScope: access.scope } });
  });

  return router;
}