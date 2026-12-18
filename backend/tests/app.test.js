import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

// Fake databases: one working, one broken
const dbUp = { query: async () => ({ rows: [{ ok: 1 }] }) };
const dbDown = { query: async () => { throw new Error('connection refused'); } };

describe('health and readiness', () => {
  it('GET /health returns 200', async () => {
    const res = await request(createApp({ db: dbUp })).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /ready returns 200 when database is up', async () => {
    const res = await request(createApp({ db: dbUp })).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.checks.database).toBe('up');
  });

  it('GET /ready returns 503 when database is down (failure path)', async () => {
    const res = await request(createApp({ db: dbDown })).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe('down');
    expect(JSON.stringify(res.body)).not.toContain('connection refused'); // no internal details leak
  });
});

describe('request id', () => {
  it('creates a request id when none is sent', async () => {
    const res = await request(createApp({ db: dbUp })).get('/health');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps a safe incoming request id', async () => {
    const res = await request(createApp({ db: dbUp })).get('/health').set('X-Request-Id', 'test-12345678');
    expect(res.headers['x-request-id']).toBe('test-12345678');
  });

  it('replaces an unsafe incoming request id', async () => {
    const res = await request(createApp({ db: dbUp })).get('/health').set('X-Request-Id', '<script>alert(1)</script>');
    expect(res.headers['x-request-id']).not.toContain('<script>');
  });
});

describe('error format', () => {
  it('unknown route returns 404 in standard format', async () => {
    const res = await request(createApp({ db: dbUp })).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.requestId).toBeDefined();
  });

  it('invalid JSON returns 400 without stack trace', async () => {
    const res = await request(createApp({ db: dbUp }))
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(res.body.error.stack).toBeUndefined();
  });
});