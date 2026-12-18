import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const AARAV = '40000000-0000-0000-0000-000000000001';
const SARA = '40000000-0000-0000-0000-000000000002';
const DR_MEHTA = '30000000-0000-0000-0000-000000000002'; // works Mon-Fri 09:00-13:00 IST

const app = createApp({ db: pool });
const tokens = {};
async function auth(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: 'Password@123' });
    tokens[name] = res.body.data.accessToken;
  }
  return { Authorization: `Bearer ${tokens[name]}` };
}

// A Monday at least 30 days ahead, so tests never depend on today's date
function futureMonday() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 30);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = futureMonday();
const at = (hhmm) => `${DAY}T${hhmm}:00+05:30`;

const book = async (who, body, headers = {}) =>
  request(app).post('/api/v1/appointments').set(await auth(who)).set(headers)
    .send({ doctor_id: DR_MEHTA, reason: 'vitest', ...body });

const slots = async () => {
  const res = await request(app).get(`/api/v1/doctors/${DR_MEHTA}/availability`).query({ date: DAY }).set(await auth('reception'));
  return res.body.data.map((s) => s.local_time);
};

// Test bookings are marked with reason 'vitest' and cleaned up, so tests can run again and again
beforeAll(async () => { await pool.query(`DELETE FROM appointments WHERE reason LIKE 'vitest%'`); });
afterAll(async () => {
  await pool.query(`DELETE FROM appointments WHERE reason LIKE 'vitest%'`);
  await pool.end();
});

let aaravAppointmentId;
let saraAppointmentId;

describe('directory', () => {
  it('lists departments', async () => {
    const res = await request(app).get('/api/v1/departments').set(await auth('reception'));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(3);
  });

  it('lists doctors', async () => {
    const res = await request(app).get('/api/v1/doctors').set(await auth('patient.aarav'));
    expect(res.body.data.some((d) => d.id === DR_MEHTA)).toBe(true);
  });

  it('requires login', async () => {
    expect((await request(app).get('/api/v1/doctors')).status).toBe(401);
  });
});

describe('availability', () => {
  it('shows 30-minute slots inside the doctor schedule', async () => {
    expect(await slots()).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30']);
  });

  it('rejects a bad date', async () => {
    const res = await request(app).get(`/api/v1/doctors/${DR_MEHTA}/availability`).query({ date: 'tomorrow' }).set(await auth('reception'));
    expect(res.status).toBe(400);
  });
});

describe('booking', () => {
  it('receptionist books a free slot, and it disappears from availability', async () => {
    const res = await book('reception', { patient_id: AARAV, starts_at: at('10:00') });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('scheduled');
    aaravAppointmentId = res.body.data.id;
    expect(await slots()).not.toContain('10:00');
  });

  it('CAPSTONE: rejects an overlapping booking for the same doctor', async () => {
    const res = await book('reception', { patient_id: SARA, starts_at: at('10:15') });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SLOT_TAKEN');
  });

  it('CAPSTONE: only one of two simultaneous bookings wins', async () => {
    const [a, b] = await Promise.all([
      book('reception', { patient_id: AARAV, starts_at: at('11:00') }),
      book('reception', { patient_id: SARA, starts_at: at('11:00') }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
  });

  it('rejects a time outside the doctor schedule', async () => {
    const res = await book('reception', { patient_id: AARAV, starts_at: at('15:00') });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OUTSIDE_SCHEDULE');
  });

  it('rejects a time in the past', async () => {
    const res = await book('reception', { patient_id: AARAV, starts_at: '2020-01-06T10:00:00+05:30' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IN_PAST');
  });

  it('rejects invalid input', async () => {
    const res = await book('reception', { patient_id: 'abc', starts_at: 'tomorrow' });
    expect(res.status).toBe(400);
  });

  it('same Idempotency-Key twice creates only ONE appointment', async () => {
    const key = `vitest-${Date.now()}`;
    const first = await book('reception', { patient_id: SARA, starts_at: at('12:00') }, { 'Idempotency-Key': key });
    const second = await book('reception', { patient_id: SARA, starts_at: at('12:00') }, { 'Idempotency-Key': key });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);
    saraAppointmentId = first.body.data.id;
    const count = await pool.query('SELECT count(*)::int AS n FROM appointments WHERE idempotency_key = $1', [key]);
    expect(count.rows[0].n).toBe(1);
  });

  it('patient cannot book for another patient', async () => {
    const res = await book('patient.aarav', { patient_id: SARA, starts_at: at('12:30') });
    expect(res.status).toBe(403);
  });

  it('patient can book for self', async () => {
    const res = await book('patient.aarav', { patient_id: AARAV, starts_at: at('12:30') });
    expect(res.status).toBe(201);
  });
});

describe('listing and cancelling', () => {
  it('patient only sees own appointments', async () => {
    const res = await request(app).get('/api/v1/appointments').query({ date: DAY }).set(await auth('patient.aarav'));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    expect(res.body.data.every((a) => a.patient_id === AARAV)).toBe(true);
  });

  it('lab technician cannot list appointments', async () => {
    const res = await request(app).get('/api/v1/appointments').set(await auth('lab.singh'));
    expect(res.status).toBe(403);
  });

  it('patient cannot cancel another patient appointment', async () => {
    const res = await request(app).post(`/api/v1/appointments/${saraAppointmentId}/cancel`).set(await auth('patient.aarav'));
    expect(res.status).toBe(403);
  });

  it('cancel frees the slot, cancelling again is rejected', async () => {
    const res = await request(app).post(`/api/v1/appointments/${aaravAppointmentId}/cancel`)
      .set(await auth('reception')).send({ reason: 'patient called' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
    expect(await slots()).toContain('10:00');

    const again = await request(app).post(`/api/v1/appointments/${aaravAppointmentId}/cancel`).set(await auth('reception'));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVALID_STATE');
  });
});