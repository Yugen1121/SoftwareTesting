const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../../src/database/connection');
const auth = require('../../src/middleware/auth.middleware');
const role = require('../../src/middleware/role.middleware');
const errorMiddleware = require('../../src/middleware/error.middleware');
const { resetDatabase, createUser } = require('./helpers/db');

require('../../src/config/logger').silent = true;

const app = express();
app.get('/protected', auth, (req, res) => res.json({ user: req.user }));
app.get('/admin-only', auth, role('admin'), (req, res) => res.json({ ok: true }));
app.use(errorMiddleware);

const tokenFor = (claims) => jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: '1h' });
const get = (path, token) => request(app).get(path).set('Authorization', `Bearer ${token}`);

describe('Auth middleware integration tests', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  it('lets an active user through and describes them from the database', async () => {
    const user = await createUser({ role: 'technician', fullName: 'Terry Technician', email: 'terry@example.com' });

    const res = await get('/protected', tokenFor({ sub: String(user.id) }));

    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({
      id: user.id,
      email: 'terry@example.com',
      fullName: 'Terry Technician',
      role: 'technician'
    });
  });

  it('rejects a valid token once the account has been deactivated', async () => {
    const user = await createUser();
    await db.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);

    const res = await get('/protected', tokenFor({ sub: String(user.id) }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('User account is unavailable.');
  });

  it('rejects a valid token once the account has been deleted', async () => {
    const user = await createUser();
    await db.query('DELETE FROM users WHERE id = $1', [user.id]);

    const res = await get('/protected', tokenFor({ sub: String(user.id) }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('User account is unavailable.');
  });

  it('uses the database role when the token claims a higher one', async () => {
    const user = await createUser({ role: 'user' });

    const res = await get('/admin-only', tokenFor({ sub: String(user.id), role: 'admin' }));

    expect(res.status).toBe(403);
  });

  it.each(['abc', '1.5', '-3', '1; DROP TABLE users'])('rejects the non-numeric subject %p with a 401', async (sub) => {
    const res = await get('/protected', tokenFor({ sub }));

    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid or expired authentication token.');
  });
});
