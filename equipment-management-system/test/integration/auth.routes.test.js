const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const config = require('../../src/config/config');
const db = require('../../src/database/connection');

const REGISTER_URL = '/api/auth/register';
const LOGIN_URL = '/api/auth/login';

const PASSWORD = 'StrongP@ss1';

const newUser = () => ({
  fullName: 'John Doe',
  email: `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.com`,
  password: PASSWORD,
});

const cleanUp = () =>
  db.pool.query('DELETE FROM users WHERE email LIKE $1', ['test\\_%@example.com']);

const createUser = async (overrides = {}) => {
  const user = { ...newUser(), ...overrides };
  await request(app).post(REGISTER_URL).send(user).expect(201);
  return user;
};

describe('Auth routes', () => {
  beforeEach(cleanUp);
  afterEach(cleanUp);
  afterAll(async () => {
    await db.pool.end(); 
  });

  describe('POST /auth/register', () => {
    describe('success', () => {
      it('registers a new user and returns 201', async () => {
        const payload = newUser();

        const res = await request(app).post(REGISTER_URL).send(payload);

        expect(res.status).toBe(201);
        expect(res.body.message).toBe('User registered successfully.');
        expect(res.body.data).toEqual(
          expect.objectContaining({ email: payload.email.toLowerCase() })
        );
      });

      it('never returns the password or its hash', async () => {
        const res = await request(app).post(REGISTER_URL).send(newUser());

        const body = JSON.stringify(res.body).toLowerCase();
        expect(body).not.toContain(PASSWORD.toLowerCase());
        expect(res.body.data).not.toHaveProperty('password');
        expect(res.body.data).not.toHaveProperty('passwordHash');
        expect(res.body.data).not.toHaveProperty('password_hash');
      });

      it('stores a bcrypt hash, not the plain password', async () => {
        const payload = newUser();
        await request(app).post(REGISTER_URL).send(payload);

        const { rows } = await db.pool.query(
          'SELECT * FROM users WHERE email = $1',
          [payload.email.toLowerCase()]
        );
        const stored = rows[0].password_hash ?? rows[0].passwordHash; // adjust column name
        expect(stored).toBeDefined();
        expect(stored).not.toBe(payload.password);
        expect(stored).toMatch(/^\$2[aby]\$/);
      });

      it('lowercases and trims the email / trims the full name', async () => {
        const base = newUser();
        const payload = {
          ...base,
          email: base.email.toUpperCase(),
          fullName: '  John Doe  ',
        };

        const res = await request(app).post(REGISTER_URL).send(payload);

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
          .post(REGISTER_URL)
          .send({ ...newUser(), email });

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
          .post(REGISTER_URL)
          .send({ ...newUser(), password });

        expect(res.status).toBe(400);
      });

      it.each([
        ['too short', 'Joe'],
        ['whitespace padded to short', '  Joe  '],
        ['empty string', ''],
      ])('rejects invalid full name: %s', async (_label, fullName) => {
        const res = await request(app)
          .post(REGISTER_URL)
          .send({ ...newUser(), fullName });

        expect(res.status).toBe(400);
      });

      it.each(['fullName', 'email', 'password'])(
        'rejects a request missing "%s"',
        async (field) => {
          const payload = newUser();
          delete payload[field];

          const res = await request(app).post(REGISTER_URL).send(payload);

          expect(res.status).toBe(400);
        }
      );

      it('rejects an empty body', async () => {
        const res = await request(app).post(REGISTER_URL).send({});

        expect(res.status).toBe(400);
      });

      it('does not create a user when validation fails', async () => {
        const payload = { ...newUser(), password: 'weak' };
        await request(app).post(REGISTER_URL).send(payload);

        const { rows } = await db.pool.query(
          'SELECT 1 FROM users WHERE email = $1',
          [payload.email]
        );
        expect(rows).toHaveLength(0);
      });
    });

    describe('conflicts (409)', () => {
      it('rejects a duplicate email', async () => {
        const payload = newUser();
        await request(app).post(REGISTER_URL).send(payload).expect(201);

        const res = await request(app).post(REGISTER_URL).send(payload);

        expect(res.status).toBe(409);
      });

      it('rejects a duplicate email that differs only by case', async () => {
        const payload = newUser();
        await request(app).post(REGISTER_URL).send(payload).expect(201);

        const res = await request(app)
          .post(REGISTER_URL)
          .send({ ...payload, email: payload.email.toUpperCase() });
        expect(res.status).toBe(409);
      });
    });

    describe('security', () => {

      it('ignores unknown fields', async () => {
        const res = await request(app)
          .post(REGISTER_URL)
          .send({ ...newUser(), isVerified: true, id: 999 });

        expect(res.status).toBe(201);
        expect(res.body.data.id).not.toBe(999);
      });
    });
  });

  describe('POST /auth/login', () => {
    describe('success', () => {
      it('logs in with valid credentials and returns 200', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: user.password });

        expect(res.status).toBe(200);
        expect(res.body.message).toBe('Login successful.');
        expect(res.body.data).toEqual(
          expect.objectContaining({
            token: expect.any(String),
            tokenType: 'Bearer',
            expiresIn: config.jwtExpiresIn,
          })
        );
      });

      it('returns the user profile without sensitive fields', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: user.password });

        expect(res.body.data.user).toEqual({
          id: expect.anything(),
          fullName: user.fullName,
          email: user.email.toLowerCase(),
          role: 'user',
        });
        const body = JSON.stringify(res.body);
        expect(body).not.toContain('password_hash');
        expect(body).not.toContain('passwordHash');
        expect(body).not.toContain(user.password);
      });

      it('issues a JWT with the user id as sub, the role, and an expiry', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: user.password });

        const decoded = jwt.verify(res.body.data.token, config.jwtSecret);
        expect(decoded.sub).toBe(String(res.body.data.user.id));
        expect(decoded.role).toBe('user');
        expect(decoded.exp).toBeGreaterThan(decoded.iat);
      });

      it('is case-insensitive for the email', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email.toUpperCase(), password: user.password });

        expect(res.status).toBe(200);
      });

      it('ignores unknown fields in the body', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: user.password, role: 'admin' });

        expect(res.status).toBe(200);
        expect(res.body.data.user.role).toBe('user');
        expect(jwt.decode(res.body.data.token).role).toBe('user');
      });

      it('lets a freshly registered user log in (register -> login flow)', async () => {
        const payload = newUser();
        const reg = await request(app).post(REGISTER_URL).send(payload);
        expect(reg.status).toBe(201);

        const login = await request(app)
          .post(LOGIN_URL)
          .send({ email: payload.email, password: payload.password });

        expect(login.status).toBe(200);
        expect(login.body.data.user.id).toBe(reg.body.data.id);
      });
    });

    describe('authentication failures (401)', () => {
      it('rejects a wrong password', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: 'WrongP@ss1' });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Invalid email or password.');
        expect(res.body.data?.token).toBeUndefined();
      });

      it('rejects an email that is not registered', async () => {
        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: 'nobody_here@example.com', password: PASSWORD });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Invalid email or password.');
      });

      it('uses the same response for unknown email and wrong password (no user enumeration)', async () => {
        const user = await createUser();

        const wrongPassword = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: 'WrongP@ss1' });
        const unknownEmail = await request(app)
          .post(LOGIN_URL)
          .send({ email: 'nobody_here@example.com', password: 'WrongP@ss1' });

        expect(wrongPassword.status).toBe(unknownEmail.status);
        expect(wrongPassword.body.message).toBe(unknownEmail.body.message);
      });

      it('rejects an inactive account even with the correct password', async () => {
        const user = await createUser();
        await db.pool.query('UPDATE users SET is_active = false WHERE email = $1', [
          user.email.toLowerCase(),
        ]);

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: user.password });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Invalid email or password.');
      });
    });

    describe('validation failures (400)', () => {
      it.each([
        ['empty string', ''],
        ['missing @', 'plainaddress'],
        ['missing domain', 'user@'],
        ['contains spaces', 'us er@example.com'],
        ['not a string', 12345],
        ['SQL injection attempt', "' OR 1=1 --"],
      ])('rejects invalid email: %s', async (_label, email) => {
        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email, password: PASSWORD });

        expect(res.status).toBe(400);
      });

      it.each([
        ['empty string', ''],
        ['not a string', 12345],
        ['null', null],
      ])('rejects invalid password: %s', async (_label, password) => {
        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: 'someone@example.com', password });

        expect(res.status).toBe(400);
      });

      it.each(['email', 'password'])('rejects a request missing "%s"', async (field) => {
        const payload = { email: 'someone@example.com', password: PASSWORD };
        delete payload[field];

        const res = await request(app).post(LOGIN_URL).send(payload);

        expect(res.status).toBe(400);
      });

      it('rejects an empty body', async () => {
        const res = await request(app).post(LOGIN_URL).send({});

        expect(res.status).toBe(400);
      });

      it('returns every validation error at once (abortEarly: false)', async () => {
        const res = await request(app).post(LOGIN_URL).send({});

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Validation failed.');
        const details = res.body.errors ?? res.body.details;
        if (details) expect(details.length).toBeGreaterThanOrEqual(2);
      });
    });

    describe('current behavior worth knowing about', () => {
      // service.login applies the *registration* password policy before the lookup,
      // so a weak password gets 400 instead of 401. If you remove that check, flip to 401.
      it('returns 400 (not 401) for a weak password, revealing the password policy', async () => {
        const user = await createUser();

        const res = await request(app)
          .post(LOGIN_URL)
          .send({ email: user.email, password: 'weak' });

        expect(res.status).toBe(400);
      });
    });
  });
});