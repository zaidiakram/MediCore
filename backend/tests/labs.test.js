import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const ROHAN = '40000000-0000-0000-0000-000000000003'; // MRN-0003
const DR_KHAN = '30000000-0000-0000-0000-000000000003';

const app = createApp({ db: pool });
const tokens = {};
async function auth(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: 'Password@123' });
    tokens[name] = res.body.data.accessToken;
  }
  return { Authorization: `Bearer ${tokens[name]}` };
}
const post = async (who, url, body = {}) => request(app).post(url).set(await auth(who)).send(body);
const get = async (who, url) => request(app).get(url).set(await auth(who));

function futureMonday(daysAhead) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = futureMonday(51);

const ENC = `SELECT e.id FROM encounters e JOIN appointments a ON a.id = e.appointment_id WHERE a.reason = 'labtest'`;
const CLEANUP = `
  DELETE FROM lab_results WHERE lab_order_id IN (SELECT id FROM lab_orders WHERE encounter_id IN (${ENC}));
  DELETE FROM lab_orders WHERE encounter_id IN (${ENC});
  DELETE FROM encounters WHERE appointment_id IN (SELECT id FROM appointments WHERE reason = 'labtest');
  DELETE FROM appointments WHERE reason = 'labtest';`;

let encId;
let orderId;

beforeAll(async () => {
  await pool.query(CLEANUP);
  const appt = await post('reception', '/api/v1/appointments',
    { patient_id: ROHAN, doctor_id: DR_KHAN, starts_at: `${DAY}T15:00:00+05:30`, reason: 'labtest' });
  expect(appt.status).toBe(201);
  expect((await post('reception', `/api/v1/appointments/${appt.body.data.id}/check-in`)).status).toBe(200);
  const enc = await post('dr.khan', '/api/v1/encounters', { appointment_id: appt.body.data.id });
  expect(enc.status).toBe(201);
  encId = enc.body.data.id;
});

afterAll(async () => {
  await pool.query(CLEANUP);
  await pool.end();
});

describe('ordering', () => {
  it('lab technician cannot order tests', async () => {
    expect((await post('lab.singh', `/api/v1/encounters/${encId}/lab-orders`, { test_code: 'HGB', test_name: 'Hemoglobin' })).status).toBe(403);
  });

  it('rejects an invalid order', async () => {
    expect((await post('dr.khan', `/api/v1/encounters/${encId}/lab-orders`, { test_code: '!', test_name: '' })).status).toBe(400);
  });

  it('treating doctor orders a test', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/lab-orders`, { test_code: 'hgb', test_name: 'Hemoglobin' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('ordered');
    expect(res.body.data.test_code).toBe('HGB');
    orderId = res.body.data.id;
  });
});

describe('lab workflow', () => {
  it('order appears in the lab worklist; doctors cannot open the worklist', async () => {
    const res = await get('lab.singh', '/api/v1/lab-orders');
    expect(res.status).toBe(200);
    expect(res.body.data.some((o) => o.id === orderId)).toBe(true);
    expect((await get('dr.khan', '/api/v1/lab-orders')).status).toBe(403);
  });

  it('cannot enter a result before processing starts', async () => {
    const res = await post('lab.singh', `/api/v1/lab-orders/${orderId}/results`, { patient_mrn: 'MRN-0003', value_numeric: 14 });
    expect(res.status).toBe(409);
  });

  it('nurse collects the sample, lab technician starts processing', async () => {
    expect((await post('nurse.rao', `/api/v1/lab-orders/${orderId}/collect`)).body.data.status).toBe('sample_collected');
    expect((await post('lab.singh', `/api/v1/lab-orders/${orderId}/start`)).body.data.status).toBe('in_progress');
  });

  it('WRONG PATIENT: result with a different MRN is rejected and audited', async () => {
    const before = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'LAB_PATIENT_MISMATCH' AND entity_id = $1`, [orderId]);
    const res = await post('lab.singh', `/api/v1/lab-orders/${orderId}/results`, { patient_mrn: 'MRN-0001', value_numeric: 14 });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('PATIENT_MISMATCH');
    const after = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'LAB_PATIENT_MISMATCH' AND entity_id = $1`, [orderId]);
    expect(after.rows[0].n).toBe(before.rows[0].n + 1);
  });

  it('rejects a result without any value', async () => {
    expect((await post('lab.singh', `/api/v1/lab-orders/${orderId}/results`, { patient_mrn: 'MRN-0003' })).status).toBe(400);
  });

  it('saves the result, calculates the flag and completes the order', async () => {
    const res = await post('lab.singh', `/api/v1/lab-orders/${orderId}/results`,
      { patient_mrn: 'MRN-0003', value_numeric: 11.0, unit: 'g/dL', reference_low: 13.0, reference_high: 17.0 });
    expect(res.status).toBe(201);
    expect(res.body.data.flag).toBe('low');
    const order = await pool.query('SELECT status FROM lab_orders WHERE id = $1', [orderId]);
    expect(order.rows[0].status).toBe('completed');
  });

  it('a second result for the same order is rejected', async () => {
    const res = await post('lab.singh', `/api/v1/lab-orders/${orderId}/results`, { patient_mrn: 'MRN-0003', value_numeric: 12 });
    expect(res.status).toBe(409);
  });
});

describe('viewing and cancelling', () => {
  it('lab technician and treating doctor can view; others cannot', async () => {
    const lab = await get('lab.singh', `/api/v1/lab-orders/${orderId}`);
    expect(lab.status).toBe(200);
    expect(lab.body.data.result.flag).toBe('low');
    expect((await get('dr.khan', `/api/v1/lab-orders/${orderId}`)).status).toBe(200);
    expect((await get('dr.mehta', `/api/v1/lab-orders/${orderId}`)).status).toBe(403);
    expect((await get('reception', `/api/v1/lab-orders/${orderId}`)).status).toBe(403);
  });

  it('ordering doctor can cancel a new order; cancelling twice is rejected', async () => {
    const order = await post('dr.khan', `/api/v1/encounters/${encId}/lab-orders`, { test_code: 'GLU', test_name: 'Glucose' });
    const id = order.body.data.id;
    expect((await post('dr.mehta', `/api/v1/lab-orders/${id}/cancel`)).status).toBe(403);
    const res = await post('dr.khan', `/api/v1/lab-orders/${id}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
    expect((await post('dr.khan', `/api/v1/lab-orders/${id}/cancel`)).status).toBe(409);
  });
});