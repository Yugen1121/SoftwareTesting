const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../../src/database/connection');
const app = require('../../src/app');
const { resetDatabase, createUser, createEquipment, hoursFromNow } = require('./helpers/db');

require('../../src/config/logger').silent = true;

describe('Booking Service Integration Tests', () => {
  let admin;
  let alice;
  let bob;
  let equipment;

  const tokenFor = (user, role) =>
    jwt.sign({ sub: String(user.id), role }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const makeUser = async (role, fullName) => {
    const user = await createUser({ role, fullName });
    return { ...user, role, token: tokenFor(user, role) };
  };

  const call = (method, path, user, body) => {
    const req = request(app)[method](path).set('Authorization', `Bearer ${user.token}`);
    return body === undefined ? req : req.send(body);
  };

  const validBody = (overrides = {}) => ({
    equipmentId: equipment.id,
    startAt: hoursFromNow(24).toISOString(),
    endAt: hoursFromNow(26).toISOString(),
    ...overrides
  });

  const insertBooking = async ({ userId = alice.id, startAt = hoursFromNow(24), endAt = hoursFromNow(26), status = 'confirmed' } = {}) => {
    const { rows } = await db.query(
      `INSERT INTO bookings(equipment_id, user_id, start_at, end_at, status)
       VALUES($1, $2, $3, $4, $5) RETURNING *`,
      [equipment.id, userId, startAt, endAt, status]
    );
    return rows[0];
  };

  const getBooking = async (id) => {
    const { rows } = await db.query('SELECT * FROM bookings WHERE id = $1', [id]);
    return rows[0];
  };

  const getEquipment = async () => {
    const { rows } = await db.query('SELECT * FROM equipment WHERE id = $1', [equipment.id]);
    return rows[0];
  };

  const setEquipmentStatus = (status) =>
    db.query('UPDATE equipment SET status = $1 WHERE id = $2', [status, equipment.id]);

  const getHistory = async () => {
    const { rows } = await db.query(
      'SELECT * FROM equipment_status_history WHERE equipment_id = $1 ORDER BY id',
      [equipment.id]
    );
    return rows;
  };

  const countBookings = async () => {
    const { rows } = await db.query('SELECT COUNT(*)::int AS total FROM bookings');
    return rows[0].total;
  };

  beforeEach(async () => {
    await resetDatabase();
    admin = await makeUser('admin', 'Ada Admin');
    alice = await makeUser('user', 'Alice Booker');
    bob = await makeUser('user', 'Bob Booker');
    equipment = await createEquipment({ code: 'CAM-001', name: 'Canon Camera' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('create', () => {
    it('creates a confirmed booking for the logged in user, ignoring a userId from the client', async () => {
      const res = await call('post', '/api/bookings', alice, validBody({ userId: bob.id }));

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ equipment_id: equipment.id, user_id: alice.id, status: 'confirmed' });
      expect((await getEquipment()).status).toBe('available');
    });

    it('marks the equipment as booked when the booking has already started', async () => {
      const res = await call('post', '/api/bookings', alice, validBody({ startAt: hoursFromNow(-1).toISOString() }));

      expect(res.status).toBe(201);
      expect((await getEquipment()).status).toBe('booked');
    });

    it('returns 404 for equipment that does not exist', async () => {
      const res = await call('post', '/api/bookings', alice, validBody({ equipmentId: 999999 }));

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Equipment not found.');
    });

    it.each(['booked', 'under_maintenance', 'out_of_service'])('rejects equipment that is "%s" with 409', async (status) => {
      await setEquipmentStatus(status);

      const res = await call('post', '/api/bookings', alice, validBody());

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Equipment is not currently available.');
      expect(await countBookings()).toBe(0);
    });

    it('rejects a booking that overlaps an existing confirmed booking', async () => {
      await insertBooking({ userId: bob.id });

      const res = await call('post', '/api/bookings', alice, validBody({ startAt: hoursFromNow(25).toISOString(), endAt: hoursFromNow(27).toISOString() }));

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Equipment is already booked during that period.');
    });

    it('allows only one of two concurrent overlapping bookings', async () => {
      const results = await Promise.all([
        call('post', '/api/bookings', alice, validBody()),
        call('post', '/api/bookings', bob, validBody())
      ]);

      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await countBookings()).toBe(1);
    });
  });
});
