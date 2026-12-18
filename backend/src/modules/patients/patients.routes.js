import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX } from '../../utils/validate.js';
import { getPatientAccess } from '../auth/access.policy.js';
import { writeAudit } from '../audit/audit.service.js';

// Which columns each scope may see
const FIELDS = {
  full:         ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender', 'phone', 'email', 'address'],
  demographics: ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender', 'phone', 'email'],
  lab:          ['id', 'mrn', 'first_name', 'last_name', 'date_of_birth', 'gender'],
  billing:      ['id', 'mrn', 'first_name', 'last_name'],
};

export function createPatientsRouter() {
  const router = Router();
  router.use(authenticate);

  router.get('/:id', async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) throw new AppError(400, 'INVALID_ID', 'Patient id must be a UUID');

    const access = await getPatientAccess(db, req.user, id);

    if (!access.exists) throw new AppError(404, 'NOT_FOUND', 'Patient not found');

    if (!access.allowed) {
      await writeAudit(db, req, {
        action: 'ACCESS_DENIED', entityType: 'patient', entityId: id, patientId: id,
        details: { reason: access.reason },
      });
      throw new AppError(403, 'FORBIDDEN', 'You are not allowed to view this patient record');
    }

    const { rows } = await db.query(`SELECT ${FIELDS[access.scope].join(', ')} FROM patients WHERE id = $1`, [id]);

    // Audit BEFORE sending data. If audit fails, the request fails (no unaudited access).
    await writeAudit(db, req, {
      action: 'VIEW', entityType: 'patient', entityId: id, patientId: id, details: { scope: access.scope },
    });

    res.json({ data: rows[0], meta: { accessScope: access.scope } });
  });

  return router;
}