const request = require('supertest');
const app = require('../../src/app');
const db = require('../../src/database/connection');
const { resetDatabase } = require('../integration/helpers/db');
const { isolatedApp, PASSWORD } = require('./helpers');

require('../../src/config/logger').silent = true;

const register = (email, password, fullName = 'Abuse Test') =>
  request(app).post('/api/auth/register').send({ fullName, email, password });

const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

const registerOrThrow = async (email, password) => {
  const res = await register(email, password);
  if (res.status !== 201) throw new Error(`Could not register ${email}: ${res.status} ${JSON.stringify(res.body)}`);
};

describe('Abuse and weak spots', () => {
  beforeAll(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('large requests', () => {
    it('refuses a body larger than 1 MB with 413 and keeps working', async () => {
      const body = JSON.stringify({ email: 'big@example.com', password: 'x'.repeat(1.2 * 1024 * 1024) });

      const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(body);

      expect(res.status).toBe(413);
      expect(res.body.success).toBe(false);
      expect(res.body.stack).toBeUndefined();
      expect((await request(app).get('/health')).status).toBe(200);
    });

    it('accepts a body just under the limit', async () => {
      const body = JSON.stringify({ email: 'big@example.com', password: 'x'.repeat(900 * 1024) });

      const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(body);

      expect(res.status).toBe(400);
    });
  });

  describe('rate limit', () => {
    it('answers requests 1 to 300 normally and request 301 with 429', async () => {
      const limited = isolatedApp();
      const statuses = [];
      let last;
      for (let i = 0; i < 305; i += 1) {
        last = await request(limited).get('/health');
        statuses.push(last.status);
      }

      expect(statuses.slice(0, 300).every((status) => status === 200)).toBe(true);
      expect(statuses[300]).toBe(429);
      expect(statuses.slice(300).every((status) => status === 429)).toBe(true);
      expect(last.headers.ratelimit).toMatch(/remaining=0/);
      expect(last.headers['retry-after']).toBeDefined();
    });

    it('counts down the remaining requests in the RateLimit header', async () => {
      const limited = isolatedApp();

      const first = await request(limited).get('/health');
      const second = await request(limited).get('/health');
      const remaining = (res) => Number(/remaining=(\d+)/.exec(res.headers.ratelimit)[1]);

      expect(remaining(first)).toBe(299);
      expect(remaining(second)).toBe(298);
    });
  });

  describe('sign-in', () => {
    const email = 'brute_security@example.com';

    beforeAll(async () => {
      await registerOrThrow(email, PASSWORD);
    });

    it('gives the same answer for an unknown email and a wrong password', async () => {
      const unknown = await login('nobody_security@example.com', 'WrongP@ss1x');
      const wrong = await login(email, 'WrongP@ss1x');

      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('does not return a token for a wrong password', async () => {
      const res = await login(email, 'WrongP@ss1x');

      expect(res.body.data).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    });

    it('answers 20 wrong passwords with 401 each time', async () => {
      for (let i = 0; i < 20; i += 1) {
        const res = await login(email, `WrongP@ss${i}x`);
        expect(res.status).toBe(401);
      }
    }, 60000);

    it.failing('does not let the right password straight in after 20 wrong ones', async () => {
      for (let i = 0; i < 20; i += 1) await login(email, `WrongP@ss${i}y`);

      const res = await login(email, PASSWORD);

      expect(res.status).not.toBe(200);
    }, 60000);
  });

  describe('long passwords', () => {
    const email = 'longpass_security@example.com';
    const original = `Aa1!${'€'.repeat(68)}`;
    const differsAfterByte72 = `Aa1!${'€'.repeat(60)}${'Z'.repeat(8)}`;

    beforeAll(async () => {
      await registerOrThrow(email, original);
    });

    it('uses passwords of 72 characters that are longer than 72 bytes and share their first 72 bytes', () => {
      expect([...original]).toHaveLength(72);
      expect([...differsAfterByte72]).toHaveLength(72);
      expect(original).not.toBe(differsAfterByte72);
      expect(Buffer.from(original).subarray(0, 72).equals(Buffer.from(differsAfterByte72).subarray(0, 72))).toBe(true);
    });

    it('accepts the password that was registered', async () => {
      expect((await login(email, original)).status).toBe(200);
    });

    it.failing('rejects a different password that matches only the first 72 bytes', async () => {
      const res = await login(email, differsAfterByte72);

      expect(res.status).toBe(401);
    });
  });
});
