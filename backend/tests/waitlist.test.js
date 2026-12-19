import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const AARAV = '40000000-0000-0000-0000-000000000001';
const SARA = '40000000-0000-0000-0000-000000000002';
const ROHAN = '40000000-0000-0000-0000-000000000003';
const DR_MEHTA = '30000000-0000-0000-0000-000000000002';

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
const DAY = futureMonday(65);
const CLEANUP = `
  DELETE FROM waitlist_entries WHERE doctor_id = '${DR_MEHTA}' AND preferred_date = '${DAY}';
  DELETE FROM appointments WHERE reason = 'waittest';`;

const entries = async () =>
  (await get('reception', `/api/v1/waitlist?doctor_id=${DR_MEHTA}&date=${DAY}`)).body.data;

let rohanApptId;
let aaravEntryId;

beforeAll(async () => {
  await pool.query(CLEANUP);
  const res = await post('reception', '/api/v1/appointments',
    { patient_id: ROHAN, doctor_id: DR_MEHTA, starts_at: `${DAY}T09:00:00+05:30`, reason: 'waittest' });
  expect(res.status).toBe(201);
  rohanApptId = res.body.data.id;
});

afterAll(async () => {
  await pool.query(CLEANUP);
  await pool.end();
});

describe('joining the waiting list', () => {
  it('receptionist adds a patient; adding twice is rejected', async () => {
    const res = await post('reception', '/api/v1/waitlist', { patient_id: SARA, doctor_id: DR_MEHTA, preferred_date: DAY });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('waiting');
    expect((await post('reception', '/api/v1/waitlist', { patient_id: SARA, doctor_id: DR_MEHTA, preferred_date: DAY })).status).toBe(409);
  });

  it('patient can add self but not someone else', async () => {
    const self = await post('patient.aarav', '/api/v1/waitlist', { patient_id: AARAV, doctor_id: DR_MEHTA, preferred_date: DAY });
    expect(self.status).toBe(201);
    aaravEntryId = self.body.data.id;
    expect((await post('patient.aarav', '/api/v1/waitlist', { patient_id: ROHAN, doctor_id: DR_MEHTA, preferred_date: DAY })).status).toBe(403);
  });

  it('rejects a past date', async () => {
    const res = await post('reception', '/api/v1/waitlist', { patient_id: ROHAN, doctor_id: DR_MEHTA, preferred_date: '2020-01-06' });
    expect(res.status).toBe(422);
  });

  it('list is in first-come order; doctors cannot open it', async () => {
    const list = await entries();
    expect(list.map((e) => e.patient_id)).toEqual([SARA, AARAV]);
    expect((await get('dr.mehta', '/api/v1/waitlist')).status).toBe(403);
  });
});

describe('automatic offer when a slot opens', () => {
  it('cancelling an appointment offers the slot to the FIRST waiting patient', async () => {
    expect((await post('reception', `/api/v1/appointments/${rohanApptId}/cancel`)).status).toBe(200);
    const list = await entries();
    const sara = list.find((e) => e.patient_id === SARA);
    const aarav = list.find((e) => e.patient_id === AARAV);
    expect(sara.status).toBe('offered');
    expect(new Date(sara.offered_slot).toISOString()).toBe(new Date(`${DAY}T09:00:00+05:30`).toISOString());
    expect(aarav.status).toBe('waiting');
  });

  it('booking the offered slot marks the entry as booked', async () => {
    const res = await post('reception', '/api/v1/appointments',
      { patient_id: SARA, doctor_id: DR_MEHTA, starts_at: `${DAY}T09:00:00+05:30`, reason: 'waittest' });
    expect(res.status).toBe(201);
    const sara = (await entries()).find((e) => e.patient_id === SARA);
    expect(sara.status).toBe('booked');
  });

  it('patient removes own entry; removing again is rejected', async () => {
    const res = await post('patient.aarav', `/api/v1/waitlist/${aaravEntryId}/remove`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('removed');
    expect((await post('patient.aarav', `/api/v1/waitlist/${aaravEntryId}/remove`)).status).toBe(409);
  });
});