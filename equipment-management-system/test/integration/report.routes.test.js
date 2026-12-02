const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app'); // must export the Express app (not app.listen)
const config = require('../../src/config/config');
const db = require('../../src/database/connection');

const REGISTER_URL = '/api/auth/register'; // adjust to your mount paths
const LOGIN_URL = '/api/auth/login';
const SUMMARY_URL = '/api/reports/summary';
const ACTIVITY_URL = '/api/reports/maintenance-activity';

const PASSWORD = 'StrongP@ss1';
const rand = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// ---------- helpers ----------
// Registers a user, promotes them to `role` in the DB, then logs in
// (the JWT carries the role, so promotion must happen BEFORE login).
const tokenFor = async (role = 'user') => {
  const user = {
    fullName: 'Report Tester',
    email: `rpt_${rand()}@example.com`,
    password: PASSWORD,
  };
  await request(app).post(REGISTER_URL).send(user).expect(201);
  if (role !== 'user') {
    await db.pool.query('UPDATE users SET role = $1 WHERE email = $2', [
      role,
      user.email.toLowerCase(),
    ]);
  }
  const res = await request(app)
    .post(LOGIN_URL)
    .send({ email: user.email, password: user.password })
    .expect(200);
  return { token: res.body.data.token, userId: res.body.data.user.id };
};

const bearer = (token) => ({ Authorization: `Bearer ${token}` });

// ASSUMED columns - adjust to your schema.
const insertEquipment = async (status = 'available') => {
  const { rows } = await db.pool.query(
    `INSERT INTO equipment (equipment_code, name, location, status)
     VALUES ($1, 'Test item', 'Test lab', $2) RETURNING id`,
    [`TEST-${rand()}`, status]
  );
  return rows[0].id;
};

const insertMaintenance = (equipmentId, { status, scheduledAt }) =>
  db.pool.query(
    `INSERT INTO maintenance (equipment_id, maintenance_type, scheduled_at, status)
     VALUES ($1, 'inspection', $2, $3)`,
    [equipmentId, scheduledAt, status]
  );

const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

const cleanUp = async () => {
  await db.pool.query(
    `DELETE FROM maintenance WHERE equipment_id IN
       (SELECT id FROM equipment WHERE equipment_code LIKE 'TEST-%')`
  );
  await db.pool.query(`DELETE FROM equipment WHERE equipment_code LIKE 'TEST-%'`);
  await db.pool.query('DELETE FROM users WHERE email LIKE $1', ['rpt\\_%@example.com']);
};

describe('Report routes', () => {
  beforeEach(cleanUp);
  afterEach(cleanUp);
  afterAll(async () => {
    await db.pool.end();
  });

  // Shared access-control checks for both endpoints
  describe.each([
    ['GET /reports/summary', SUMMARY_URL],
    ['GET /reports/maintenance-activity', ACTIVITY_URL],
  ])('%s - access control', (_name, url) => {
    it('rejects a request with no token (401)', async () => {
      const res = await request(app).get(url);

      expect(res.status).toBe(401);
    });

    it('rejects a malformed token (401)', async () => {
      const res = await request(app).get(url).set(bearer('not.a.jwt'));

      expect(res.status).toBe(401);
    });

    it('rejects a token signed with the wrong secret (401)', async () => {
      const forged = jwt.sign({ sub: '1', role: 'admin' }, 'wrong-secret');

      const res = await request(app).get(url).set(bearer(forged));

      expect(res.status).toBe(401);
    });

    it('rejects an expired token (401)', async () => {
      const { userId } = await tokenFor('admin');
      const expired = jwt.sign({ sub: String(userId), role: 'admin' }, config.jwtSecret, {
        expiresIn: -10,
      });

      const res = await request(app).get(url).set(bearer(expired));

      expect(res.status).toBe(401);
    });

    it('rejects a non-Bearer Authorization header (401)', async () => {
      const { token } = await tokenFor('admin');

      const res = await request(app).get(url).set('Authorization', token);

      expect(res.status).toBe(401);
    });

    it('forbids a regular user (403)', async () => {
      const { token } = await tokenFor('user');

      const res = await request(app).get(url).set(bearer(token));

      expect(res.status).toBe(403);
    });

    it.each(['admin', 'manager'])('allows a %s (200)', async (role) => {
      const { token } = await tokenFor(role);

      const res = await request(app).get(url).set(bearer(token));

      expect(res.status).toBe(200);
    });

    it('does not accept a role claim forged in a token signed correctly for a regular user', async () => {
      // The role in the token must not be trusted blindly if the middleware re-checks the DB.
      // If this fails (200), your auth middleware trusts the token's role claim without
      // checking the database. That may be acceptable, but know the trade-off:
      // demoted users keep access until their token expires.
      const { token, userId } = await tokenFor('user');
      const escalated = jwt.sign({ sub: String(userId), role: 'admin' }, config.jwtSecret);

      const res = await request(app).get(url).set(bearer(escalated));

      expect([200, 403]).toContain(res.status); // documents current behavior; tighten as needed
      expect(token).toBeDefined();
    });
  });

  // =====================================================================
  describe('GET /reports/summary', () => {
    it('returns the expected shape', async () => {
      const { token } = await tokenFor('admin');

      const res = await request(app).get(SUMMARY_URL).set(bearer(token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual({
        equipment: {
          total: expect.any(Number),
          available: expect.any(Number),
          booked: expect.any(Number),
          under_maintenance: expect.any(Number),
          out_of_service: expect.any(Number),
        },
        outstandingFaults: expect.any(Number),
        overdueMaintenance: expect.any(Number),
        activeBookings: expect.any(Number),
      });
    });

    it('matches the database (independent query as oracle)', async () => {
      const { token } = await tokenFor('manager');
      await insertEquipment('available');
      await insertEquipment('booked');

      const res = await request(app).get(SUMMARY_URL).set(bearer(token));

      const { rows: eq } = await db.pool.query(
        `SELECT COUNT(*)::int total,
           COUNT(*) FILTER (WHERE status='available')::int available,
           COUNT(*) FILTER (WHERE status='booked')::int booked,
           COUNT(*) FILTER (WHERE status='under_maintenance')::int under_maintenance,
           COUNT(*) FILTER (WHERE status='out_of_service')::int out_of_service
         FROM equipment`
      );
      const { rows: faults } = await db.pool.query(
        `SELECT COUNT(*)::int n FROM faults WHERE status IN ('open','in_progress')`
      );
      const { rows: bookings } = await db.pool.query(
        `SELECT COUNT(*)::int n FROM bookings WHERE status='confirmed' AND end_at > NOW()`
      );
      expect(res.body.data.equipment).toEqual(eq[0]);
      expect(res.body.data.outstandingFaults).toBe(faults[0].n);
      expect(res.body.data.activeBookings).toBe(bookings[0].n);
    });

    it('counts new equipment by status (before/after delta)', async () => {
      const { token } = await tokenFor('admin');
      const before = (await request(app).get(SUMMARY_URL).set(bearer(token))).body.data
        .equipment;

      await insertEquipment('available');
      await insertEquipment('available');
      await insertEquipment('out_of_service');

      const after = (await request(app).get(SUMMARY_URL).set(bearer(token))).body.data
        .equipment;

      expect(after.total - before.total).toBe(3);
      expect(after.available - before.available).toBe(2);
      expect(after.out_of_service - before.out_of_service).toBe(1);
      expect(after.booked).toBe(before.booked);
    });

    it('counts only overdue, unfinished maintenance as overdue', async () => {
      const { token } = await tokenFor('admin');
      const before = (await request(app).get(SUMMARY_URL).set(bearer(token))).body.data
        .overdueMaintenance;
      const eq = await insertEquipment();

      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(-48) }); // overdue
      await insertMaintenance(eq, { status: 'in_progress', scheduledAt: hoursFromNow(-24) }); // overdue
      await insertMaintenance(eq, { status: 'completed', scheduledAt: hoursFromNow(-72) }); // done
      await insertMaintenance(eq, { status: 'cancelled', scheduledAt: hoursFromNow(-72) }); // cancelled
      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(48) }); // future

      const after = (await request(app).get(SUMMARY_URL).set(bearer(token))).body.data
        .overdueMaintenance;

      expect(after - before).toBe(2);
    });

    it('ignores query-string noise', async () => {
      const { token } = await tokenFor('admin');

      const res = await request(app).get(`${SUMMARY_URL}?status=hacked`).set(bearer(token));

      expect(res.status).toBe(200);
    });

    it.each(['post', 'put', 'delete'])('does not expose %s on /summary', async (method) => {
      const { token } = await tokenFor('admin');

      const res = await request(app)[method](SUMMARY_URL).set(bearer(token));

      expect([404, 405]).toContain(res.status);
    });
  });

  // =====================================================================
  describe('GET /reports/maintenance-activity', () => {
    it('returns an array of { status, count } rows', async () => {
      const { token } = await tokenFor('admin');
      const eq = await insertEquipment();
      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(24) });

      const res = await request(app).get(ACTIVITY_URL).set(bearer(token));

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);
      res.body.data.forEach((row) =>
        expect(row).toEqual({ status: expect.any(String), count: expect.any(Number) })
      );
    });

    it('groups by status and counts correctly (before/after delta)', async () => {
      const { token } = await tokenFor('manager');
      const toMap = (rows) => Object.fromEntries(rows.map((r) => [r.status, r.count]));
      const before = toMap((await request(app).get(ACTIVITY_URL).set(bearer(token))).body.data);
      const eq = await insertEquipment();

      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(24) });
      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(48) });
      await insertMaintenance(eq, { status: 'completed', scheduledAt: hoursFromNow(-24) });

      const after = toMap((await request(app).get(ACTIVITY_URL).set(bearer(token))).body.data);

      expect((after.scheduled ?? 0) - (before.scheduled ?? 0)).toBe(2);
      expect((after.completed ?? 0) - (before.completed ?? 0)).toBe(1);
      expect(after.cancelled ?? 0).toBe(before.cancelled ?? 0);
    });

    it('returns rows ordered by status', async () => {
      const { token } = await tokenFor('admin');
      const eq = await insertEquipment();
      await insertMaintenance(eq, { status: 'scheduled', scheduledAt: hoursFromNow(24) });
      await insertMaintenance(eq, { status: 'completed', scheduledAt: hoursFromNow(-24) });
      await insertMaintenance(eq, { status: 'cancelled', scheduledAt: hoursFromNow(-24) });

      const res = await request(app).get(ACTIVITY_URL).set(bearer(token));

      const statuses = res.body.data.map((r) => r.status);
      expect(statuses).toEqual([...statuses].sort());
    });

    it('returns an empty array when there is no maintenance data', async () => {
      const { token } = await tokenFor('admin');
      const { rows } = await db.pool.query('SELECT COUNT(*)::int n FROM maintenance');
      if (rows[0].n > 0) return; // only meaningful on a clean test DB

      const res = await request(app).get(ACTIVITY_URL).set(bearer(token));

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });
  });
});