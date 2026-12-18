import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { validateBody } from '../../utils/validate.js';
import { withTransaction } from '../../utils/db.js';
import { writeAudit } from '../audit/audit.service.js';
import { checkId } from '../care/care.routes.js';

const TYPES = ['treatment', 'data_sharing', 'fhir_exchange', 'communication'];
const grantSchema = z.object({ consent_type: z.enum(TYPES) });

// Only the patient themself, a receptionist or an admin may manage consent
async function checkConsentAccess(db, req, patientId) {
  checkId(patientId, 'Patient');
  const p = await db.query('SELECT user_id FROM patients WHERE id = $1', [patientId]);
  if (!p.rowCount) throw new AppError(404, 'NOT_FOUND', 'Patient not found');
  const { role, id } = req.user;
  const ok = role === 'receptionist' || role === 'admin' || (role === 'patient' && p.rows[0].user_id === id);
  if (!ok) {
    await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'consent', patientId, details: { reason: 'cannot manage consent' } });
    throw new AppError(403, 'FORBIDDEN', 'You cannot manage consent for this patient');
  }
}

export function createConsentRouter() {
  const r = Router();

  r.get('/patients/:id/consents', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    await checkConsentAccess(db, req, req.params.id);
    const { rows } = await db.query(
      `SELECT id, consent_type, status, granted_at, revoked_at FROM consents
        WHERE patient_id = $1 ORDER BY granted_at DESC`, [req.params.id]);
    await writeAudit(db, req, { action: 'VIEW', entityType: 'consent', patientId: req.params.id });
    res.json({ data: rows });
  });

  r.post('/patients/:id/consents', authenticate, validateBody(grantSchema), async (req, res) => {
    const db = req.app.locals.db;
    const patientId = req.params.id;
    await checkConsentAccess(db, req, patientId);
    try {
      const data = await withTransaction(db, async (client) => {
        const ins = await client.query(
          `INSERT INTO consents (patient_id, consent_type, status, recorded_by)
           VALUES ($1, $2, 'granted', $3)
           RETURNING id, consent_type, status, granted_at`, [patientId, req.body.consent_type, req.user.id]);
        await writeAudit(client, req, {
          action: 'CONSENT_GRANT', entityType: 'consent', entityId: ins.rows[0].id, patientId,
          details: { consent_type: req.body.consent_type },
        });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'ALREADY_GRANTED', 'This consent is already active');
      throw err;
    }
  });

  r.post('/patients/:id/consents/:type/revoke', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    const { id: patientId, type } = req.params;
    if (!TYPES.includes(type)) throw new AppError(400, 'INVALID_TYPE', `consent type must be one of: ${TYPES.join(', ')}`);
    await checkConsentAccess(db, req, patientId);

    const data = await withTransaction(db, async (client) => {
      const u = await client.query(
        `UPDATE consents SET status = 'revoked', revoked_at = now()
          WHERE patient_id = $1 AND consent_type = $2 AND status = 'granted'
          RETURNING id, consent_type, status, granted_at, revoked_at`, [patientId, type]);
      if (!u.rowCount) throw new AppError(404, 'NO_ACTIVE_CONSENT', 'There is no active consent of this type');
      await writeAudit(client, req, {
        action: 'CONSENT_REVOKE', entityType: 'consent', entityId: u.rows[0].id, patientId, details: { consent_type: type },
      });
      return u.rows[0];
    });
    res.json({ data });
  });

  return r;
}