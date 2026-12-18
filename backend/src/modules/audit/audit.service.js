// Writes one row to the append-only audit_logs table.
// If this throws, the caller must NOT return clinical data (fail closed).
export async function writeAudit(db, req, { action, entityType, entityId = null, patientId = null, details = {}, actor }) {
  const user = actor ?? req.user;
  await db.query(
    `INSERT INTO audit_logs
       (actor_user_id, actor_role, action, entity_type, entity_id, patient_id, request_id, ip_address, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [user?.id ?? null, user?.role ?? null, action, entityType, entityId, patientId,
     req.id ?? null, req.ip ?? null, details],
  );
}