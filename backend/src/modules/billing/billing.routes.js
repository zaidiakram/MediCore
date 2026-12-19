import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/AppError.js';
import { UUID_REGEX, validateBody } from '../../utils/validate.js';
import { parsePagination } from '../../utils/pagination.js';
import { withTransaction } from '../../utils/db.js';
import { writeAudit } from '../audit/audit.service.js';
import { checkId } from '../care/care.routes.js';

const KEY_REGEX = /^[A-Za-z0-9_-]{8,100}$/;
const STATUSES = ['draft', 'issued', 'paid', 'void'];
const hasMax2Decimals = (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const toCents = (v) => Math.round(Number(v) * 100);

const createSchema = z.object({ encounter_id: z.string().regex(UUID_REGEX, 'Must be a UUID') });
const itemSchema = z.object({
  description: z.string().trim().min(2).max(200),
  quantity: z.number().int().min(1).max(100),
  unit_price: z.number().min(0).max(1000000).refine(hasMax2Decimals, 'Use at most 2 decimal places'),
});
const paySchema = z.object({
  amount: z.number().positive().refine(hasMax2Decimals, 'Use at most 2 decimal places'),
  method: z.enum(['cash', 'card_sandbox', 'upi_sandbox']),
});
const voidSchema = z.object({ reason: z.string().trim().min(3).max(300) });

async function loadInvoice(db, id, lock = false) {
  const { rows } = await db.query(
    `SELECT i.id, i.invoice_no, i.patient_id, i.encounter_id, i.status, i.currency, i.issued_at, i.created_at,
            p.user_id AS patient_user_id
       FROM invoices i JOIN patients p ON p.id = i.patient_id
      WHERE i.id = $1 ${lock ? 'FOR UPDATE OF i' : ''}`, [id]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  return rows[0];
}

async function invoiceTotal(db, id) {
  const { rows } = await db.query('SELECT total_amount FROM invoice_totals WHERE invoice_id = $1', [id]);
  return rows[0].total_amount;
}

function requireStatus(inv, allowed) {
  if (!allowed.includes(inv.status)) throw new AppError(409, 'INVALID_TRANSITION', `Invoice is ${inv.status}`);
}

async function findPayment(db, key) {
  const { rows } = await db.query(
    `SELECT id, invoice_id, amount, method, reference, created_at FROM payments WHERE idempotency_key = $1`, [key]);
  return rows[0];
}

const hideInternal = ({ patient_user_id, ...rest }) => rest;

export function createBillingRouter() {
  const r = Router();

  // Create a draft invoice for a finished encounter
  r.post('/invoices', authenticate, requireRole('billing_officer'), validateBody(createSchema), async (req, res) => {
    const db = req.app.locals.db;
    const enc = await db.query('SELECT id, patient_id, status FROM encounters WHERE id = $1', [req.body.encounter_id]);
    if (!enc.rowCount) throw new AppError(404, 'NOT_FOUND', 'Encounter not found');
    if (enc.rows[0].status !== 'finished') {
      throw new AppError(422, 'ENCOUNTER_NOT_FINISHED', 'Only finished encounters can be billed');
    }
    try {
      const data = await withTransaction(db, async (client) => {
        const ins = await client.query(
          `INSERT INTO invoices (invoice_no, patient_id, encounter_id, status)
           VALUES ('INV-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('invoice_no_seq')::text, 6, '0'), $1, $2, 'draft')
           RETURNING id, invoice_no, patient_id, encounter_id, status, currency, created_at`,
          [enc.rows[0].patient_id, enc.rows[0].id]);
        await writeAudit(client, req, { action: 'CREATE', entityType: 'invoice', entityId: ins.rows[0].id, patientId: enc.rows[0].patient_id });
        return ins.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') throw new AppError(409, 'INVOICE_EXISTS', 'This encounter already has an invoice');
      throw err;
    }
  });

  r.get('/invoices', authenticate, requireRole('billing_officer'), async (req, res) => {
    const db = req.app.locals.db;
    const status = req.query.status;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw new AppError(400, 'INVALID_FILTER', `status must be one of: ${STATUSES.join(', ')}`);
    }
    const { page, limit, offset } = parsePagination(req.query);
    const count = await db.query('SELECT count(*)::int AS n FROM invoices WHERE ($1::text IS NULL OR status = $1::text)', [status ?? null]);
    const { rows } = await db.query(
      `SELECT i.id, i.invoice_no, i.status, i.issued_at, p.mrn, p.first_name, p.last_name, t.total_amount
         FROM invoices i
         JOIN patients p       ON p.id = i.patient_id
         JOIN invoice_totals t ON t.invoice_id = i.id
        WHERE ($1::text IS NULL OR i.status = $1::text)
        ORDER BY i.created_at DESC
        LIMIT $2 OFFSET $3`, [status ?? null, limit, offset]);
    res.json({ data: rows, meta: { page, limit, total: count.rows[0].n } });
  });

  // Billing officer, admin, or the patient who owns the invoice
  r.get('/invoices/:id', authenticate, async (req, res) => {
    const db = req.app.locals.db;
    checkId(req.params.id, 'Invoice');
    const inv = await loadInvoice(db, req.params.id);
    const { role, id: userId } = req.user;
    const ok = role === 'billing_officer' || role === 'admin' || (role === 'patient' && inv.patient_user_id === userId);
    if (!ok) {
      await writeAudit(db, req, { action: 'ACCESS_DENIED', entityType: 'invoice', entityId: inv.id, patientId: inv.patient_id });
      throw new AppError(403, 'FORBIDDEN', 'You are not allowed to view this invoice');
    }
    const [items, total, payment] = await Promise.all([
      db.query('SELECT id, description, quantity, unit_price FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [inv.id]),
      invoiceTotal(db, inv.id),
      db.query('SELECT id, amount, method, reference, created_at FROM payments WHERE invoice_id = $1', [inv.id]),
    ]);
    await writeAudit(db, req, { action: 'VIEW', entityType: 'invoice', entityId: inv.id, patientId: inv.patient_id });
    res.json({ data: { ...hideInternal(inv), items: items.rows, total_amount: total, payment: payment.rows[0] ?? null } });
  });

  r.post('/invoices/:id/items', authenticate, requireRole('billing_officer'), validateBody(itemSchema), async (req, res) => {
    checkId(req.params.id, 'Invoice');
    const data = await withTransaction(req.app.locals.db, async (client) => {
      const inv = await loadInvoice(client, req.params.id, true);
      requireStatus(inv, ['draft']);
      const ins = await client.query(
        `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price)
         VALUES ($1, $2, $3, $4) RETURNING id, description, quantity, unit_price`,
        [inv.id, req.body.description, req.body.quantity, req.body.unit_price]);
      await writeAudit(client, req, { action: 'ADD_ITEM', entityType: 'invoice', entityId: inv.id, patientId: inv.patient_id });
      return ins.rows[0];
    });
    res.status(201).json({ data });
  });

  // draft -> issued (needs at least one item)
  r.post('/invoices/:id/issue', authenticate, requireRole('billing_officer'), async (req, res) => {
    checkId(req.params.id, 'Invoice');
    const data = await withTransaction(req.app.locals.db, async (client) => {
      const inv = await loadInvoice(client, req.params.id, true);
      requireStatus(inv, ['draft']);
      const items = await client.query('SELECT count(*)::int AS n FROM invoice_items WHERE invoice_id = $1', [inv.id]);
      if (!items.rows[0].n) throw new AppError(422, 'NO_ITEMS', 'Add at least one item before issuing');
      const u = await client.query(
        `UPDATE invoices SET status = 'issued', issued_at = now() WHERE id = $1
         RETURNING id, invoice_no, status, issued_at`, [inv.id]);
      await writeAudit(client, req, { action: 'ISSUE', entityType: 'invoice', entityId: inv.id, patientId: inv.patient_id });
      return { ...u.rows[0], total_amount: await invoiceTotal(client, inv.id) };
    });
    res.json({ data });
  });

  // issued -> paid (sandbox payment, retry-safe with Idempotency-Key)
  r.post('/invoices/:id/pay', authenticate, requireRole('billing_officer'), validateBody(paySchema), async (req, res) => {
    const db = req.app.locals.db;
    const { id } = req.params;
    checkId(id, 'Invoice');
    const key = req.get('idempotency-key');
    if (!key || !KEY_REGEX.test(key)) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key header (8-100 letters, digits, - or _)');
    }

    const replay = (payment) => {
      if (payment.invoice_id !== id) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used for another invoice');
      }
      return res.status(200).json({ data: payment, meta: { idempotent_replay: true } });
    };

    const existing = await findPayment(db, key);
    if (existing) return replay(existing);

    try {
      const data = await withTransaction(db, async (client) => {
        const inv = await loadInvoice(client, id, true);
        requireStatus(inv, ['issued']);
        const total = await invoiceTotal(client, id);
        if (toCents(total) !== toCents(req.body.amount)) {
          throw new AppError(422, 'AMOUNT_MISMATCH', `Amount must equal the invoice total (${total})`);
        }
        const pay = await client.query(
          `INSERT INTO payments (invoice_id, amount, method, reference, idempotency_key, received_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, invoice_id, amount, method, reference, created_at`,
          [id, req.body.amount, req.body.method, `SANDBOX-${randomUUID().slice(0, 8).toUpperCase()}`, key, req.user.id]);
        await client.query(`UPDATE invoices SET status = 'paid' WHERE id = $1`, [id]);
        await writeAudit(client, req, {
          action: 'PAYMENT', entityType: 'invoice', entityId: id, patientId: inv.patient_id,
          details: { amount: req.body.amount, method: req.body.method },
        });
        return pay.rows[0];
      });
      res.status(201).json({ data });
    } catch (err) {
      if (err.code === '23505') {
        const again = await findPayment(db, key);
        if (again) return replay(again);
        throw new AppError(409, 'ALREADY_PAID', 'This invoice is already paid');
      }
      throw err;
    }
  });

  // draft/issued -> void (paid invoices cannot be voided)
  r.post('/invoices/:id/void', authenticate, requireRole('billing_officer'), validateBody(voidSchema), async (req, res) => {
    checkId(req.params.id, 'Invoice');
    const data = await withTransaction(req.app.locals.db, async (client) => {
      const inv = await loadInvoice(client, req.params.id, true);
      requireStatus(inv, ['draft', 'issued']);
      const u = await client.query(`UPDATE invoices SET status = 'void' WHERE id = $1 RETURNING id, invoice_no, status`, [inv.id]);
      await writeAudit(client, req, {
        action: 'VOID', entityType: 'invoice', entityId: inv.id, patientId: inv.patient_id, details: { reason: req.body.reason },
      });
      return u.rows[0];
    });
    res.json({ data });
  });

  return r;
}