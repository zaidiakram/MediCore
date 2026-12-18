import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const app = createApp({ db: pool });
const tokens = {};
async function auth(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: 'Password@123' });
    tokens[name] = res.body.data.accessToken;
  }
  return { Authorization: `Bearer ${tokens[name]}` };
}

afterAll(async () => { await pool.end(); });

describe('patient registration', () => {
  it('receptionist registers a patient with consent in one transaction', async () => {
    const res = await request(app).post('/api/v1/patients').set(await auth('reception')).send({
      first_name: 'Test', last_name: 'Vitest', date_of_birth: '2000-01-15', gender: 'female',
      phone: '+910000009999', treatment_consent: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.mrn).toMatch(/^MRN-\d{6}$/);

    const id = res.body.data.id;
    const consent = await pool.query(`SELECT status FROM consents WHERE patient_id = $1 AND consent_type = 'treatment'`, [id]);
    expect(consent.rows[0].status).toBe('granted');
    const audit = await pool.query(`SELECT count(*)::int AS n FROM audit_logs WHERE action = 'CREATE' AND patient_id = $1`, [id]);
    expect(audit.rows[0].n).toBe(1);
  });

  it('rejects invalid data with field errors', async () => {
    const res = await request(app).post('/api/v1/patients').set(await auth('reception'))
      .send({ first_name: '', date_of_birth: '2999-01-01', phone: 'abc' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['first_name', 'last_name', 'date_of_birth', 'phone']));
  });

  it('doctor cannot register patients', async () => {
    const res = await request(app).post('/api/v1/patients').set(await auth('dr.mehta'))
      .send({ first_name: 'X', last_name: 'Y', date_of_birth: '2000-01-01' });
    expect(res.status).toBe(403);
  });
});

describe('patient list', () => {
  it('paginates', async () => {
    const res = await request(app).get('/api/v1/patients').query({ limit: 2 }).set(await auth('reception'));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    expect(res.body.meta.total).toBeGreaterThanOrEqual(3);
  });

  it('searches by name', async () => {
    const res = await request(app).get('/api/v1/patients').query({ search: 'Sharma' }).set(await auth('reception'));
    expect(res.body.data.some((p) => p.last_name === 'Sharma')).toBe(true);
  });

  it('rejects bad pagination', async () => {
    const res = await request(app).get('/api/v1/patients').query({ limit: 1000 }).set(await auth('reception'));
    expect(res.status).toBe(400);
  });

  it('doctor cannot list all patients', async () => {
    const res = await request(app).get('/api/v1/patients').set(await auth('dr.mehta'));
    expect(res.status).toBe(403);
  });
});