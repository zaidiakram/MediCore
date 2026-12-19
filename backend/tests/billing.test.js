import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const ROHAN = '40000000-0000-0000-0000-000000000003';
const DR_KHAN = '30000000-0000-0000-0000-000000000003';
const SEED_ENCOUNTER = '60000000-0000-0000-0000-000000000001'; // already has INV-2026-0001

const app = createApp({ db: pool });
const tokens = {};
async function auth(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: 'Password@123' });
    tokens[name] = res.body.data.accessToken;
  }
  return { Authorization: `Bearer ${tokens[name]}` };
}
const post = async (who, url, body = {}, headers = {}) => request(app).post(url).set(await auth(who)).set(headers).send(body);
const get = async (who, url) => request(app).get(url).set(await auth(who));

function futureMonday(daysAhead) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = futureMonday(58);

const ENC = `SELECT e.id FROM encounters e JOIN appointments a ON a.id = e.appointment_id WHERE a.reason = 'billtest'`;
const INV = `SELECT id FROM invoices WHERE encounter_id IN (${ENC})`;
const CLEANUP = `
  DELETE FROM payments WHERE invoice_id IN (${INV});
  DELETE FROM invoice_items WHERE invoice_id IN (${INV});
  DELETE FROM invoices WHERE encounter_id IN (${ENC});
  DELETE FROM diagnoses WHERE encounter_id IN (${ENC});
  DELETE FROM encounters WHERE appointment_id IN (SELECT id FROM appointments WHERE reason = 'billtest');
  DELETE FROM appointments WHERE reason = 'billtest';`;

let encId;
let invoiceId;

beforeAll(async () => {
  await pool.query(CLEANUP);
  const appt = await post('reception', '/api/v1/appointments',
    { patient_id: ROHAN, doctor_id: DR_KHAN, starts_at: `${DAY}T16:00:00+05:30`, reason: 'billtest' });
  expect(appt.status).toBe(201);
  expect((await post('reception', `/api/v1/appointments/${appt.body.data.id}/check-in`)).status).toBe(200);
  const enc = await post('dr.khan', '/api/v1/encounters', { appointment_id: appt.body.data.id });
  encId = enc.body.data.id;
  expect((await post('dr.khan', `/api/v1/encounters/${encId}/diagnoses`, { code: 'R07.9', description: 'Chest pain (synthetic)' })).status).toBe(201);
});

afterAll(async () => {
  await pool.query(CLEANUP);
  await pool.end();
});

describe('creating invoices', () => {
  it('doctor cannot create invoices', async () => {
    expect((await post('dr.khan', '/api/v1/invoices', { encounter_id: encId })).status).toBe(403);
  });

  it('cannot bill an encounter that is not finished', async () => {
    const res = await post('billing.das', '/api/v1/invoices', { encounter_id: encId });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ENCOUNTER_NOT_FINISHED');
  });

  it('billing officer creates a draft invoice after the encounter is finished', async () => {
    expect((await post('dr.khan', `/api/v1/encounters/${encId}/finish`)).status).toBe(200);
    const res = await post('billing.das', '/api/v1/invoices', { encounter_id: encId });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.invoice_no).toMatch(/^INV-\d{4}-\d{6}$/);
    invoiceId = res.body.data.id;
  });

  it('only one invoice per encounter', async () => {
    expect((await post('billing.das', '/api/v1/invoices', { encounter_id: encId })).status).toBe(409);
    expect((await post('billing.das', '/api/v1/invoices', { encounter_id: SEED_ENCOUNTER })).status).toBe(409);
  });
});

describe('items and issuing', () => {
  it('cannot issue an empty invoice', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/issue`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_ITEMS');
  });

  it('rejects invalid items', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/items`, { description: 'X', quantity: 0, unit_price: 1.234 });
    expect(res.status).toBe(400);
  });

  it('adds items and issues the invoice', async () => {
    expect((await post('billing.das', `/api/v1/invoices/${invoiceId}/items`, { description: 'Cardiology consultation', quantity: 1, unit_price: 800 })).status).toBe(201);
    expect((await post('billing.das', `/api/v1/invoices/${invoiceId}/items`, { description: 'ECG', quantity: 2, unit_price: 150 })).status).toBe(201);
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/issue`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('issued');
    expect(res.body.data.total_amount).toBe('1100.00');
  });

  it('items cannot be added after issuing', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/items`, { description: 'Extra', quantity: 1, unit_price: 10 });
    expect(res.status).toBe(409);
  });
});

describe('payment (sandbox)', () => {
  it('requires an Idempotency-Key', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/pay`, { amount: 1100, method: 'cash' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('rejects a wrong amount', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/pay`, { amount: 1000, method: 'cash' }, { 'Idempotency-Key': `bill-${Date.now()}-a` });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('AMOUNT_MISMATCH');
  });

  it('pays once; the same key again does not charge twice', async () => {
    const key = `bill-${Date.now()}-b`;
    const first = await post('billing.das', `/api/v1/invoices/${invoiceId}/pay`, { amount: 1100, method: 'upi_sandbox' }, { 'Idempotency-Key': key });
    expect(first.status).toBe(201);
    const second = await post('billing.das', `/api/v1/invoices/${invoiceId}/pay`, { amount: 1100, method: 'upi_sandbox' }, { 'Idempotency-Key': key });
    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);
    const count = await pool.query('SELECT count(*)::int AS n FROM payments WHERE invoice_id = $1', [invoiceId]);
    expect(count.rows[0].n).toBe(1);
  });

  it('a new key cannot pay an already paid invoice', async () => {
    const res = await post('billing.das', `/api/v1/invoices/${invoiceId}/pay`, { amount: 1100, method: 'cash' }, { 'Idempotency-Key': `bill-${Date.now()}-c` });
    expect(res.status).toBe(409);
  });

  it('a paid invoice cannot be voided', async () => {
    expect((await post('billing.das', `/api/v1/invoices/${invoiceId}/void`, { reason: 'mistake' })).status).toBe(409);
  });
});

describe('viewing', () => {
  it('billing officer sees items, total and payment', async () => {
    const res = await get('billing.das', `/api/v1/invoices/${invoiceId}`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('paid');
    expect(res.body.data.items).toHaveLength(2);
    expect(res.body.data.payment.method).toBe('upi_sandbox');
    expect(res.body.data.patient_user_id).toBeUndefined();
  });

  it('another patient cannot see this invoice', async () => {
    expect((await get('patient.aarav', `/api/v1/invoices/${invoiceId}`)).status).toBe(403);
  });

  it('billing officer can list invoices by status', async () => {
    const res = await get('billing.das', '/api/v1/invoices?status=paid');
    expect(res.status).toBe(200);
    expect(res.body.data.some((i) => i.id === invoiceId)).toBe(true);
  });
});