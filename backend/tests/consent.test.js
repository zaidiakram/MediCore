import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const AARAV = '40000000-0000-0000-0000-000000000001';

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

let patientId; // a fresh test patient, so seed data is never changed

beforeAll(async () => {
  const res = await post('reception', '/api/v1/patients',
    { first_name: 'Consent', last_name: 'Vitest', date_of_birth: '1995-06-01' });
  expect(res.status).toBe(201);
  patientId = res.body.data.id;
});

afterAll(async () => { await pool.end(); });

describe('consent management', () => {
  it('new patient starts with no consents', async () => {
    const res = await get('reception', `/api/v1/patients/${patientId}/consents`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('receptionist grants treatment consent; granting twice is rejected', async () => {
    const res = await post('reception', `/api/v1/patients/${patientId}/consents`, { consent_type: 'treatment' });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('granted');
    const again = await post('reception', `/api/v1/patients/${patientId}/consents`, { consent_type: 'treatment' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_GRANTED');
  });

  it('rejects an unknown consent type', async () => {
    expect((await post('reception', `/api/v1/patients/${patientId}/consents`, { consent_type: 'everything' })).status).toBe(400);
  });

  it('another patient cannot manage this consent', async () => {
    expect((await post('patient.aarav', `/api/v1/patients/${patientId}/consents`, { consent_type: 'communication' })).status).toBe(403);
    expect((await get('patient.aarav', `/api/v1/patients/${patientId}/consents`)).status).toBe(403);
  });

  it('doctor cannot manage consent', async () => {
    expect((await get('dr.mehta', `/api/v1/patients/${patientId}/consents`)).status).toBe(403);
  });

  it('patient can see own consents', async () => {
    const res = await get('patient.aarav', `/api/v1/patients/${AARAV}/consents`);
    expect(res.status).toBe(200);
    expect(res.body.data.some((c) => c.consent_type === 'treatment')).toBe(true);
  });

  it('revoke works once; revoking again returns 404', async () => {
    const res = await post('reception', `/api/v1/patients/${patientId}/consents/treatment/revoke`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('revoked');
    expect((await post('reception', `/api/v1/patients/${patientId}/consents/treatment/revoke`)).status).toBe(404);
  });

  it('grant and revoke are written to the audit log', async () => {
    const { rows } = await pool.query(
      `SELECT action FROM audit_logs WHERE patient_id = $1 AND action IN ('CONSENT_GRANT', 'CONSENT_REVOKE') ORDER BY id`, [patientId]);
    expect(rows.map((r) => r.action)).toEqual(['CONSENT_GRANT', 'CONSENT_REVOKE']);
  });
});