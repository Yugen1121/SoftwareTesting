const request = require('supertest');
const app = require('../../src/app');
const db = require('../../src/database/connection');
const { resetDatabase } = require('../integration/helpers/db');
const { makeUser, call } = require('./helpers');

require('../../src/config/logger').silent = true;

describe('Security headers and error responses', () => {
  let user;

  beforeAll(async () => {
    await resetDatabase();
    user = await makeUser('user', 'Alice Reader');
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('response headers', () => {
    it('sends the helmet headers and no X-Powered-By', async () => {
      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeDefined();
      expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['referrer-policy']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('sends the same headers on an error response', async () => {
      const res = await request(app).get('/api/equipment');

      expect(res.status).toBe(401);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('sends rate limit headers', async () => {
      const res = await request(app).get('/health');

      expect(res.headers.ratelimit).toBeDefined();
      expect(res.headers['ratelimit-policy']).toBeDefined();
    });
  });

  describe('error bodies', () => {
    it('answers an unknown route with a JSON 404', async () => {
      const res = await request(app).get('/api/not-a-route');

      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/json/);
      expect(res.body.success).toBe(false);
    });

    it('answers malformed JSON with a 400 and no stack trace', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": ');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.stack).toBeUndefined();
    });

    it('does not include a stack trace or SQL in a 500 response', async () => {
      const res = await call(app, 'get', '/api/equipment/99999999999999999999', user);

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.stack).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/SELECT|FROM equipment|node_modules|at .*\.js/i);
    });

    it.failing('answers an id too large for the database with a 400 and no database wording', async () => {
      const res = await call(app, 'get', '/api/equipment/99999999999999999999', user);

      expect(res.status).toBe(400);
      expect(res.body.message).not.toMatch(/bigint|out of range|invalid input/i);
    });

    it('answers a non-numeric id with a 400 that does not show the database error', async () => {
      const res = await call(app, 'get', '/api/equipment/abc', user);

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toMatch(/invalid input syntax|SELECT/i);
    });
  });
});
