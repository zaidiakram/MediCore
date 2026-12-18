// Decides IF a user may see a patient's record, and HOW MUCH of it (scope).
// Scopes: full | demographics | lab | billing

const allow = (scope, reason) => ({ allowed: true, exists: true, scope, reason });
const deny = (reason) => ({ allowed: false, exists: true, scope: null, reason });

async function one(db, sql, params) {
  const { rows } = await db.query(sql, params);
  return rows[0];
}

const HAS_TREATMENT_CONSENT = `EXISTS (SELECT 1 FROM consents c
  WHERE c.patient_id = $1 AND c.consent_type = 'treatment' AND c.status = 'granted')`;

export async function getPatientAccess(db, user, patientId) {
  const patient = await one(db, 'SELECT id, user_id FROM patients WHERE id = $1', [patientId]);
  if (!patient) return { allowed: false, exists: false, scope: null, reason: 'not found' };

  switch (user.role) {
    case 'patient':
      return patient.user_id === user.id ? allow('full', 'own record') : deny('not own record');

    case 'doctor': {
      const r = await one(db, `SELECT
          (EXISTS (SELECT 1 FROM appointments a JOIN staff s ON s.id = a.doctor_id
                    WHERE a.patient_id = $1 AND s.user_id = $2 AND a.status <> 'cancelled')
        OR EXISTS (SELECT 1 FROM encounters e JOIN staff s ON s.id = e.doctor_id
                    WHERE e.patient_id = $1 AND s.user_id = $2)) AS related,
          ${HAS_TREATMENT_CONSENT} AS consent`, [patientId, user.id]);
      if (!r.related) return deny('no care relationship');
      if (!r.consent) return deny('no active treatment consent');
      return allow('full', 'treating doctor');
    }

    case 'nurse': {
      const r = await one(db, `SELECT
          EXISTS (SELECT 1 FROM appointments a JOIN staff n ON n.department_id = a.department_id
                   WHERE a.patient_id = $1 AND n.user_id = $2 AND a.status <> 'cancelled') AS related,
          ${HAS_TREATMENT_CONSENT} AS consent`, [patientId, user.id]);
      if (!r.related) return deny('patient not in nurse department');
      if (!r.consent) return deny('no active treatment consent');
      return allow('full', 'department nurse');
    }

    case 'lab_technician': {
      const r = await one(db, `SELECT EXISTS (SELECT 1 FROM lab_orders
          WHERE patient_id = $1 AND status <> 'cancelled') AS has_order`, [patientId]);
      return r.has_order ? allow('lab', 'has lab order') : deny('no lab order');
    }

    case 'billing_officer': {
      const r = await one(db, `SELECT
          EXISTS (SELECT 1 FROM invoices   WHERE patient_id = $1)
       OR EXISTS (SELECT 1 FROM encounters WHERE patient_id = $1) AS billable`, [patientId]);
      return r.billable ? allow('billing', 'billable patient') : deny('nothing to bill');
    }

    case 'receptionist':
      return allow('demographics', 'front desk');

    case 'admin':
      return allow('demographics', 'administration (no clinical access)');

    default:
      return deny('unknown role');
  }
}