import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const ROHAN = '40000000-0000-0000-0000-000000000003';   // has treatment consent, active "Synthetic Med A"
const DR_KHAN = '30000000-0000-0000-0000-000000000003'; // works Mon-Fri 14:00-18:00 IST

const app = createApp({ db: pool });
const tokens = {};
async function auth(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: 'Password@123' });
    tokens[name] = res.body.data.accessToken;
  }
  return { Authorization: `Bearer ${tokens[name]}` };
}

function futureMonday(daysAhead) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = futureMonday(44);

// Remove everything this test file created (children first because of foreign keys)
const CLEANUP = `
  DELETE FROM prescriptions WHERE encounter_id IN
    (SELECT e.id FROM encounters e JOIN appointments a ON a.id = e.appointment_id WHERE a.reason = 'caretest');
  DELETE FROM diagnoses WHERE encounter_id IN
    (SELECT e.id FROM encounters e JOIN appointments a ON a.id = e.appointment_id WHERE a.reason = 'caretest');
  DELETE FROM encounters WHERE appointment_id IN (SELECT id FROM appointments WHERE reason = 'caretest');
  DELETE FROM appointments WHERE reason = 'caretest';`;

let apptId;
let encId;
let rxId;

beforeAll(async () => {
  await pool.query(CLEANUP);
  const res = await request(app).post('/api/v1/appointments').set(await auth('reception'))
    .send({ patient_id: ROHAN, doctor_id: DR_KHAN, starts_at: `${DAY}T14:00:00+05:30`, reason: 'caretest' });
  expect(res.status).toBe(201);
  apptId = res.body.data.id;
});

afterAll(async () => {
  await pool.query(CLEANUP);
  await pool.end();
});

const post = async (who, url, body = {}) => request(app).post(url).set(await auth(who)).send(body);

describe('check-in and starting an encounter', () => {
  it('doctor cannot start before the patient is checked in', async () => {
    const res = await post('dr.khan', '/api/v1/encounters', { appointment_id: apptId });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('NOT_CHECKED_IN');
  });

  it('receptionist checks the patient in; second check-in is rejected', async () => {
    const res = await post('reception', `/api/v1/appointments/${apptId}/check-in`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('checked_in');
    expect((await post('reception', `/api/v1/appointments/${apptId}/check-in`)).status).toBe(409);
  });

  it('another doctor cannot start this encounter', async () => {
    expect((await post('dr.mehta', '/api/v1/encounters', { appointment_id: apptId })).status).toBe(403);
  });

  it('treating doctor starts the encounter; a second one is rejected', async () => {
    const res = await post('dr.khan', '/api/v1/encounters', { appointment_id: apptId });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('in_progress');
    encId = res.body.data.id;
    const again = await post('dr.khan', '/api/v1/encounters', { appointment_id: apptId });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ENCOUNTER_EXISTS');
  });
});

describe('diagnoses and prescriptions', () => {
  it('cannot finish without a diagnosis', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/finish`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DIAGNOSIS_REQUIRED');
  });

  it('rejects an invalid diagnosis code', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/diagnoses`, { code: 'hello', description: 'test' });
    expect(res.status).toBe(400);
  });

  it('other doctor cannot add a diagnosis', async () => {
    const res = await post('dr.mehta', `/api/v1/encounters/${encId}/diagnoses`, { code: 'R07.9', description: 'Chest pain' });
    expect(res.status).toBe(403);
  });

  it('treating doctor adds a diagnosis', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/diagnoses`, { code: 'r07.9', description: 'Chest pain (synthetic)' });
    expect(res.status).toBe(201);
    expect(res.body.data.code).toBe('R07.9'); // normalised to upper case
  });

  it('rejects an invalid prescription', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/prescriptions`,
      { medication_name: 'Synthetic Med B', dosage: '1 tablet', frequency: 'Daily', duration_days: 0 });
    expect(res.status).toBe(400);
  });

  it('rejects a medicine that is already active for the patient', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/prescriptions`,
      { medication_name: 'synthetic med a', dosage: '1 tablet', frequency: 'Daily', duration_days: 5 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_PRESCRIPTION');
  });

  it('treating doctor prescribes a new medicine', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/prescriptions`,
      { medication_name: 'Synthetic Med B', dosage: '1 tablet', frequency: 'Twice daily', duration_days: 5 });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('active');
    rxId = res.body.data.id;
  });

  it('nurse cannot prescribe', async () => {
    const res = await post('nurse.rao', `/api/v1/encounters/${encId}/prescriptions`,
      { medication_name: 'Synthetic Med C', dosage: '1', frequency: 'Daily', duration_days: 1 });
    expect(res.status).toBe(403);
  });
});

describe('viewing and finishing', () => {
  it('treating doctor sees the encounter with diagnoses and prescriptions', async () => {
    const res = await request(app).get(`/api/v1/encounters/${encId}`).set(await auth('dr.khan'));
    expect(res.status).toBe(200);
    expect(res.body.data.diagnoses).toHaveLength(1);
    expect(res.body.data.prescriptions).toHaveLength(1);
  });

  it('unrelated doctor cannot view the encounter', async () => {
    const res = await request(app).get(`/api/v1/encounters/${encId}`).set(await auth('dr.mehta'));
    expect(res.status).toBe(403);
  });

  it('finishing closes the encounter and completes the appointment', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/finish`, { notes: 'Synthetic note' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('finished');
    const appt = await pool.query('SELECT status FROM appointments WHERE id = $1', [apptId]);
    expect(appt.rows[0].status).toBe('completed');
  });

  it('no changes after the encounter is finished', async () => {
    const res = await post('dr.khan', `/api/v1/encounters/${encId}/diagnoses`, { code: 'R51', description: 'Headache' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ENCOUNTER_CLOSED');
  });

  it('prescribing doctor cancels a prescription; cancelling again is rejected', async () => {
    const res = await post('dr.khan', `/api/v1/prescriptions/${rxId}/cancel`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
    expect((await post('dr.khan', `/api/v1/prescriptions/${rxId}/cancel`)).status).toBe(409);
  });
});