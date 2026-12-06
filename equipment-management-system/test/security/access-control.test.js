const app = require('../../src/app');
const db = require('../../src/database/connection');
const { resetDatabase, createEquipment, hoursFromNow } = require('../integration/helpers/db');
const { makeUser, call } = require('./helpers');

require('../../src/config/logger').silent = true;

const HASH_MARKER = 'not-a-real-hash';

describe('Access control, mass assignment and data exposure', () => {
  let admin;
  let technician;
  let alice;
  let bob;
  let laptop;
  let projector;
  let aliceBooking;

  const book = (user, equipment, startHours, endHours, extra = {}) =>
    call(app, 'post', '/api/bookings', user, {
      equipmentId: equipment.id,
      startAt: hoursFromNow(startHours).toISOString(),
      endAt: hoursFromNow(endHours).toISOString(),
      ...extra
    });

  beforeAll(async () => {
    await resetDatabase();
    admin = await makeUser('admin', 'Ada Admin');
    technician = await makeUser('technician', 'Terry Technician');
    alice = await makeUser('user', 'Alice Reader');
    bob = await makeUser('user', 'Bob Reader');
    laptop = await createEquipment({ code: 'LAP-001', name: 'Dell Laptop' });
    projector = await createEquipment({ code: 'PRJ-001', name: 'Projector' });
  });

  beforeEach(async () => {
    await db.query('TRUNCATE bookings, faults, maintenance RESTART IDENTITY CASCADE');
    await db.query("UPDATE equipment SET status = 'available'");
    aliceBooking = (await book(alice, laptop, 24, 26, { purpose: 'Alice work' })).body.data;
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('mass assignment', () => {
    it('ignores userId and status sent when creating a booking', async () => {
      const res = await book(bob, projector, 30, 32, { userId: alice.id, status: 'cancelled', id: 9999 });

      expect(res.status).toBe(201);
      expect(Number(res.body.data.user_id)).toBe(Number(bob.id));
      expect(res.body.data.status).toBe('confirmed');
      expect(Number(res.body.data.id)).not.toBe(9999);
    });

    it('ignores status and user_id sent when updating a booking', async () => {
      const res = await call(app, 'put', `/api/bookings/${aliceBooking.id}`, alice, {
        purpose: 'Changed',
        status: 'cancelled',
        userId: bob.id
      });

      expect(res.status).toBe(200);
      const { rows } = await db.query('SELECT user_id, status, purpose FROM bookings WHERE id = $1', [aliceBooking.id]);
      expect(Number(rows[0].user_id)).toBe(Number(alice.id));
      expect(rows[0].status).toBe('confirmed');
      expect(rows[0].purpose).toBe('Changed');
    });

    it('ignores status and id sent when updating equipment', async () => {
      const res = await call(app, 'put', `/api/equipment/${projector.id}`, admin, {
        name: 'Projector 2',
        status: 'out_of_service',
        id: 9999
      });

      expect(res.status).toBe(200);
      const { rows } = await db.query('SELECT id, status, name FROM equipment WHERE equipment_code = $1', ['PRJ-001']);
      expect(Number(rows[0].id)).toBe(Number(projector.id));
      expect(rows[0].status).toBe('available');
      expect(rows[0].name).toBe('Projector 2');
    });

    it('ignores a role sent when registering', async () => {
      const res = await call(app, 'post', '/api/auth/register', null, {
        fullName: 'Sneaky Person',
        email: 'sneaky_security@example.com',
        password: 'StrongP@ss1',
        role: 'admin',
        isActive: false
      });

      expect(res.status).toBe(201);
      const { rows } = await db.query(
        'SELECT r.name AS role, u.is_active FROM users u JOIN roles r ON r.id = u.role_id WHERE u.email = $1',
        ['sneaky_security@example.com']
      );
      expect(rows[0].role).toBe('user');
      expect(rows[0].is_active).toBe(true);
    });
  });

  describe('other users bookings', () => {
    it('does not let a user change another user\'s booking', async () => {
      const res = await call(app, 'put', `/api/bookings/${aliceBooking.id}`, bob, { purpose: 'Hijacked' });

      expect(res.status).toBe(403);
      const { rows } = await db.query('SELECT purpose FROM bookings WHERE id = $1', [aliceBooking.id]);
      expect(rows[0].purpose).toBe('Alice work');
    });

    it('does not let a user cancel another user\'s booking', async () => {
      const res = await call(app, 'delete', `/api/bookings/${aliceBooking.id}`, bob);

      expect(res.status).toBe(403);
      const { rows } = await db.query('SELECT status FROM bookings WHERE id = $1', [aliceBooking.id]);
      expect(rows[0].status).toBe('confirmed');
    });

    it('lists only the caller\'s own bookings, even when another userId is asked for', async () => {
      await book(bob, projector, 40, 42);

      const res = await call(app, 'get', `/api/bookings?userId=${alice.id}`, bob);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(Number(res.body.data[0].user_id)).toBe(Number(bob.id));
    });

    it('lets staff list bookings for any user', async () => {
      const res = await call(app, 'get', `/api/bookings?userId=${alice.id}`, admin);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });
  });

  describe('endpoints that need a role', () => {
    const attempts = [
      ['get', '/api/users', 'a user lists accounts'],
      ['get', '/api/faults', 'a user lists faults'],
      ['get', '/api/maintenance', 'a user lists maintenance'],
      ['get', '/api/reports/summary', 'a user reads reports'],
      ['post', '/api/equipment', 'a user creates equipment'],
      ['delete', '/api/equipment/1', 'a user deletes equipment'],
      ['patch', '/api/equipment/1/status', 'a user changes equipment status']
    ];

    it.each(attempts)('refuses %s (%s)', async (method, path) => {
      const res = await call(app, method, path, alice, { status: 'available' });

      expect(res.status).toBe(403);
    });

    it('refuses a technician who deletes equipment', async () => {
      const res = await call(app, 'delete', `/api/equipment/${projector.id}`, technician);

      expect(res.status).toBe(403);
    });

    it('refuses every one of these requests without a token', async () => {
      for (const [method, path] of attempts) {
        const res = await call(app, method, path, null, { status: 'available' });
        expect(res.status).toBe(401);
      }
    });
  });

  describe('data exposure', () => {
    const targets = [
      ['admin', 'get', '/api/users'],
      ['admin', 'get', '/api/bookings'],
      ['admin', 'get', '/api/equipment'],
      ['admin', 'get', '/api/faults'],
      ['admin', 'get', '/api/maintenance'],
      ['admin', 'get', '/api/reports/summary'],
      ['admin', 'get', '/api/reports/maintenance-activity'],
      ['alice', 'get', '/api/bookings']
    ];

    it.each(targets)('never returns a password or hash for %s on %s %s', async (who, method, path) => {
      const caller = who === 'admin' ? admin : alice;
      const res = await call(app, method, path, caller);

      expect(res.status).toBe(200);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain(HASH_MARKER);
      expect(text).not.toMatch(/password/i);
    });

    it('does not return a hash from register or login', async () => {
      const email = 'exposure_security@example.com';
      const registered = await call(app, 'post', '/api/auth/register', null, {
        fullName: 'Exposure Test',
        email,
        password: 'StrongP@ss1'
      });
      const loggedIn = await call(app, 'post', '/api/auth/login', null, { email, password: 'StrongP@ss1' });

      expect(registered.status).toBe(201);
      expect(loggedIn.status).toBe(200);
      expect(JSON.stringify([registered.body, loggedIn.body])).not.toMatch(/password|\$2[aby]\$/i);
    });
  });
});
