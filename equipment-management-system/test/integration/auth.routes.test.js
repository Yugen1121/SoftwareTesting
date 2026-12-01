const request = require('supertest');
const app = require('../../src/app');
const db = require('../../src/database/connection');

const URL = '/api/auth/register';

const validUser = () => ({
  fullName: 'John Doe',
  email: `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.com`,
  password: 'StrongP@ss1',
});

const TEST_EMAIL_PATTERN = 'test\\_%@example.com';

const cleanUp = () =>
  db.pool.query('DELETE FROM users WHERE email LIKE $1', [TEST_EMAIL_PATTERN]);

describe('POST /auth/register', () => {
  beforeEach(cleanUp);
  afterEach(cleanUp);
  afterAll(async () => {
    await db.pool.end();
  });

  describe('success', () => {
    it('registers a new user and returns 201', async () => {
      const payload = validUser();

      const res = await request(app).post(URL).send(payload);

      expect(res.status).toBe(201);
      expect(res.body.message).toBe('User registered successfully.');
      expect(res.body.data).toEqual(
        expect.objectContaining({ email: payload.email.toLowerCase() })
      );
    });

    it('never returns the password or its hash', async () => {
      const res = await request(app).post(URL).send(validUser());

      const body = JSON.stringify(res.body).toLowerCase();
      expect(body).not.toContain('strongp@ss1');
      expect(res.body.data).not.toHaveProperty('password');
      expect(res.body.data).not.toHaveProperty('passwordHash');
      expect(res.body.data).not.toHaveProperty('password_hash');
    });

    it('stores a bcrypt hash, not the plain password', async () => {
      const payload = validUser();
      await request(app).post(URL).send(payload);

      const { rows } = await db.pool.query(
        'SELECT * FROM users WHERE email = $1',
        [payload.email.toLowerCase()]
      );
      const stored = rows[0].password_hash ?? rows[0].passwordHash;
      expect(stored).toBeDefined();
      expect(stored).not.toBe(payload.password);
      expect(stored).toMatch(/^\$2[aby]\$/);
    });

    it('lowercases and trims the email / trims the full name', async () => {
      const base = validUser();
      const payload = {
        ...base,
        email: base.email.toUpperCase(),
        fullName: '  John Doe  ',
      };

      const res = await request(app).post(URL).send(payload);

      expect(res.status).toBe(201);
      expect(res.body.data.email).toBe(base.email.toLowerCase());
      expect(res.body.data.fullName ?? res.body.data.full_name).toBe('John Doe');
    });
  });

  describe('validation failures (400)', () => {
    it.each([
      ['empty string', ''],
      ['missing @', 'plainaddress'],
      ['missing domain', 'user@'],
      ['missing local part', '@example.com'],
      ['missing TLD', 'user@example'],
      ['contains spaces', 'us er@example.com'],
      ['not a string', 12345],
    ])('rejects invalid email: %s', async (_label, email) => {
      const res = await request(app)
        .post(URL)
        .send({ ...validUser(), email });

      expect(res.status).toBe(400);
    });

    it.each([
      ['too short', 'Ab1!'],
      ['no uppercase', 'strongp@ss1'],
      ['no lowercase', 'STRONGP@SS1'],
      ['no number', 'StrongP@ss'],
      ['no special character', 'StrongPass1'],
      ['empty string', ''],
    ])('rejects weak password: %s', async (_label, password) => {
      const res = await request(app)
        .post(URL)
        .send({ ...validUser(), password });

      expect(res.status).toBe(400);
    });

    it.each([
      ['too short', 'Joe'],
      ['whitespace padded to short', '  Joe  '],
      ['empty string', ''],
    ])('rejects invalid full name: %s', async (_label, fullName) => {
      const res = await request(app)
        .post(URL)
        .send({ ...validUser(), fullName });

      expect(res.status).toBe(400);
    });

    it.each(['fullName', 'email', 'password'])(
      'rejects a request missing "%s"',
      async (field) => {
        const payload = validUser();
        delete payload[field];

        const res = await request(app).post(URL).send(payload);

        expect(res.status).toBe(400);
      }
    );

    it('rejects an empty body', async () => {
      const res = await request(app).post(URL).send({});

      expect(res.status).toBe(400);
    });

    it('does not create a user when validation fails', async () => {
      const payload = { ...validUser(), password: 'weak' };
      await request(app).post(URL).send(payload);

      const { rows } = await db.pool.query(
        'SELECT 1 FROM users WHERE email = $1',
        [payload.email]
      );
      expect(rows).toHaveLength(0);
    });
  });

  describe('conflicts (409)', () => {
    it('rejects a duplicate email', async () => {
      const payload = validUser();
      await request(app).post(URL).send(payload).expect(201);

      const res = await request(app).post(URL).send(payload);

      expect(res.status).toBe(409);
    });

    it('rejects a duplicate email that differs only by case', async () => {
      const payload = validUser();
      await request(app).post(URL).send(payload).expect(201);

      const res = await request(app)
        .post(URL)
        .send({ ...payload, email: payload.email.toUpperCase() });
      expect(res.status).toBe(409);
    });
  });

  describe('security', () => {
    it('ignores unknown fields', async () => {
      const res = await request(app)
        .post(URL)
        .send({ ...validUser(), isVerified: true, id: 999 });

      expect(res.status).toBe(201);
      expect(res.body.data.id).not.toBe(999);
    });
  });
});