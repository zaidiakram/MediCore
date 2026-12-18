import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/config/db.js';

const P1 = '40000000-0000-0000-0000-000000000001'; // Aarav - Dr Mehta, General Medicine
const P2 = '40000000-0000-0000-0000-000000000002'; // Sara  - Dr Mehta, General Medicine
const P3 = '40000000-0000-0000-0000-000000000003'; // Rohan - Dr Khan, Cardiology, lab order + invoice
const PASSWORD = 'Password@123';

const app = createApp({ db: pool });
const tokens = {};

async function tokenFor(name) {
  if (!tokens[name]) {
    const res = await request(app).post('/api/v1/auth/login').send({ email: `${name}@medicore.test`, password: PASSWORD });
    expect(res.status).toBe(200);
    tokens[name] = res.body.data.accessToken;
  }
  return tokens[name];
}

const refreshCookie = (res) =>
  res.headers['set-cookie'].find((c) => c.startsWith('medicore_rt=')).split(';')[0];

async function countAudit(action, column, value) {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM audit_logs WHERE action = $1 AND ${column} = $2`, [action, value]);
  return rows[0].n;
}

afterAll(async () => { await pool.end(); });

describe('login', () => {
  it('logs in with correct password and sets httpOnly refresh cookie', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'dr.mehta@medicore.test', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.role).toBe('doctor');
    expect(res.headers['set-cookie'].join(';')).toContain('HttpOnly');
  });

  it('rejects wrong password and writes LOGIN_FAILED audit', async () => {
    const before = await countAudit('LOGIN_FAILED', "details->>'email'", 'dr.khan@medicore.test');
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'dr.khan@medicore.test', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(await countAudit('LOGIN_FAILED', "details->>'email'", 'dr.khan@medicore.test')).toBe(before + 1);
  });

  it('rejects invalid input', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks brute force after 10 failed attempts', async () => {
    const fresh = createApp({ db: pool });
    let last;
    for (let i = 0; i < 11; i++) {
      last = await request(fresh).post('/api/v1/auth/login').send({ email: 'nurse.rao@medicore.test', password: 'wrong' });
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });
});

describe('protected routes', () => {
  it('rejects requests without a token', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
  });

  it('rejects a tampered token', async () => {
    const token = await tokenFor('dr.mehta');
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token.slice(0, -2)}xx`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('/me returns the logged-in user', async () => {
    const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${await tokenFor('dr.mehta')}`);
    expect(res.status).toBe(200);
    expect(res.body.data.email).toBe('dr.mehta@medicore.test');
    expect(res.body.data.password_hash).toBeUndefined();
  });
});

describe('refresh token sessions', () => {
  it('rotates refresh token and revokes the session when an old token is reused', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'reception@medicore.test', password: PASSWORD });
    const oldCookie = refreshCookie(login);

    const r1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(r1.status).toBe(200);
    const newCookie = refreshCookie(r1);

    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', oldCookie);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('SESSION_REVOKED');

    const afterReuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', newCookie);
    expect(afterReuse.status).toBe(401); // whole family revoked
  });

  it('logout ends the session', async () => {
    const login = await request(app).post('/api/v1/auth/login').send({ email: 'billing.das@medicore.test', password: PASSWORD });
    const cookie = refreshCookie(login);
    expect((await request(app).post('/api/v1/auth/logout').set('Cookie', cookie)).status).toBe(204);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)).status).toBe(401);
  });
});

describe('patient record access (RBAC + record level + consent)', () => {
  it.each([
    ['dr.mehta',      P1, 200, 'full'],         // own patient
    ['dr.mehta',      P3, 403, null],           // not his patient
    ['dr.khan',       P3, 200, 'full'],
    ['patient.aarav', P1, 200, 'full'],         // own record
    ['patient.aarav', P2, 403, null],           // IDOR attempt on another patient
    ['nurse.rao',     P1, 200, 'full'],         // same department
    ['nurse.rao',     P3, 403, null],           // other department
    ['lab.singh',     P3, 200, 'lab'],          // has lab order
    ['lab.singh',     P1, 403, null],
    ['billing.das',   P3, 200, 'billing'],
    ['reception',     P3, 200, 'demographics'],
    ['admin',         P3, 200, 'demographics'],
  ])('%s -> patient %s returns %i', async (user, patientId, status, scope) => {
    const res = await request(app).get(`/api/v1/patients/${patientId}`).set('Authorization', `Bearer ${await tokenFor(user)}`);
    expect(res.status).toBe(status);
    if (scope) expect(res.body.meta.accessScope).toBe(scope);
  });

  it('billing scope does not include clinical or contact details', async () => {
    const res = await request(app).get(`/api/v1/patients/${P3}`).set('Authorization', `Bearer ${await tokenFor('billing.das')}`);
    expect(res.body.data.date_of_birth).toBeUndefined();
    expect(res.body.data.phone).toBeUndefined();
  });

  it('denied access is written to the audit log', async () => {
    const before = await countAudit('ACCESS_DENIED', 'patient_id', P2);
    await request(app).get(`/api/v1/patients/${P2}`).set('Authorization', `Bearer ${await tokenFor('patient.aarav')}`);
    expect(await countAudit('ACCESS_DENIED', 'patient_id', P2)).toBe(before + 1);
  });

  it('successful view is written to the audit log', async () => {
    const before = await countAudit('VIEW', 'patient_id', P1);
    await request(app).get(`/api/v1/patients/${P1}`).set('Authorization', `Bearer ${await tokenFor('dr.mehta')}`);
    expect(await countAudit('VIEW', 'patient_id', P1)).toBe(before + 1);
  });

  it('doctor loses access when treatment consent is revoked', async () => {
    const token = await tokenFor('dr.mehta');
    const view = () => request(app).get(`/api/v1/patients/${P2}`).set('Authorization', `Bearer ${token}`);
    expect((await view()).status).toBe(200);

    await pool.query(`UPDATE consents SET status = 'revoked', revoked_at = now()
                      WHERE patient_id = $1 AND consent_type = 'treatment' AND status = 'granted'`, [P2]);
    try {
      expect((await view()).status).toBe(403);
    } finally {
      await pool.query(`INSERT INTO consents (patient_id, consent_type, status) VALUES ($1, 'treatment', 'granted')`, [P2]);
    }
  });

  it('invalid id returns 400, unknown id returns 404', async () => {
    const token = await tokenFor('reception');
    expect((await request(app).get('/api/v1/patients/abc').set('Authorization', `Bearer ${token}`)).status).toBe(400);
    expect((await request(app).get('/api/v1/patients/40000000-0000-0000-0000-000000000999').set('Authorization', `Bearer ${token}`)).status).toBe(404);
  });
});