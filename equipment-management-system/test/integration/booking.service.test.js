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

  describe('list', () => {
    it('only returns the logged in user\'s own bookings, even when another userId is given', async () => {
      const aliceBooking = await insertBooking();
      await insertBooking({ userId: bob.id, startAt: hoursFromNow(48), endAt: hoursFromNow(50) });

      const res = await call('get', `/api/bookings?userId=${bob.id}`, alice);

      expect(res.status).toBe(200);
      expect(res.body.data.map((b) => b.id)).toEqual([aliceBooking.id]);
      expect(res.body.data[0]).toMatchObject({ equipment_code: 'CAM-001', booked_by: 'Alice Booker' });
    });

    it('lets an admin see every booking and filter by status', async () => {
      const confirmedBooking = await insertBooking();
      const cancelledBooking = await insertBooking({ userId: bob.id, startAt: hoursFromNow(48), endAt: hoursFromNow(50), status: 'cancelled' });

      const allRes = await call('get', '/api/bookings', admin);
      const filteredRes = await call('get', '/api/bookings?status=cancelled', admin);

      expect(allRes.body.data.map((b) => b.id)).toEqual([cancelledBooking.id, confirmedBooking.id]);
      expect(filteredRes.body.data.map((b) => b.id)).toEqual([cancelledBooking.id]);
    });
  });

  describe('update', () => {
    let booking;

    beforeEach(async () => {
      booking = await insertBooking();
    });

    it('lets the owner reschedule their booking', async () => {
      const endAt = hoursFromNow(28).toISOString();

      const res = await call('put', `/api/bookings/${booking.id}`, alice, { endAt, purpose: 'Moved' });

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ purpose: 'Moved', status: 'confirmed' });
      expect(new Date(res.body.data.end_at)).toEqual(new Date(endAt));
    });

    it('does not let a user change someone else\'s booking, but an admin can', async () => {
      const bobRes = await call('put', `/api/bookings/${booking.id}`, bob, { purpose: 'Hijacked' });
      const adminRes = await call('put', `/api/bookings/${booking.id}`, admin, { purpose: 'Changed by admin' });

      expect(bobRes.status).toBe(403);
      expect(bobRes.body.message).toBe('You can only modify your own bookings.');
      expect(adminRes.status).toBe(200);
    });

    it('returns 404 for a booking that does not exist', async () => {
      const res = await call('put', '/api/bookings/999999', alice, { purpose: 'x' });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Booking not found.');
    });

    it('rejects changing a booking that is not confirmed', async () => {
      const cancelledBooking = await insertBooking({ startAt: hoursFromNow(48), endAt: hoursFromNow(50), status: 'cancelled' });

      const res = await call('put', `/api/bookings/${cancelledBooking.id}`, alice, { purpose: 'Too late' });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Only confirmed bookings can be changed.');
    });

    it('rejects a new end time that is before the existing start time', async () => {
      const res = await call('put', `/api/bookings/${booking.id}`, alice, { endAt: hoursFromNow(23).toISOString() });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Booking end must be after start.');
    });

    it('rejects moving the booking onto another confirmed booking', async () => {
      await insertBooking({ userId: bob.id, startAt: hoursFromNow(30), endAt: hoursFromNow(32) });

      const res = await call('put', `/api/bookings/${booking.id}`, alice, { endAt: hoursFromNow(31).toISOString() });

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Updated booking conflicts with another reservation.');
      expect((await getBooking(booking.id)).end_at).toEqual(booking.end_at);
    });
  });

  describe('cancel', () => {
    it('cancels a future booking without touching the equipment', async () => {
      const booking = await insertBooking();

      const res = await call('delete', `/api/bookings/${booking.id}`, alice);

      expect(res.status).toBe(200);
      expect((await getBooking(booking.id)).status).toBe('cancelled');
      expect((await getEquipment()).status).toBe('available');
      expect(await getHistory()).toHaveLength(0);
    });

    it('frees booked equipment and records the change when an active booking is cancelled', async () => {
      const booking = await insertBooking({ startAt: hoursFromNow(-1), endAt: hoursFromNow(1) });
      await setEquipmentStatus('booked');

      await call('delete', `/api/bookings/${booking.id}`, alice);

      expect((await getEquipment()).status).toBe('available');
      expect(await getHistory()).toMatchObject([
        { old_status: 'booked', new_status: 'available', changed_by: alice.id, reason: 'Booking cancelled' }
      ]);
    });

    it('does not let a user cancel someone else\'s booking', async () => {
      const booking = await insertBooking();

      const res = await call('delete', `/api/bookings/${booking.id}`, bob);

      expect(res.status).toBe(403);
      expect((await getBooking(booking.id)).status).toBe('confirmed');
    });

    it('returns 404 for a missing booking and 409 for one already cancelled', async () => {
      const cancelledBooking = await insertBooking({ status: 'cancelled' });

      const missingRes = await call('delete', '/api/bookings/999999', alice);
      const cancelledRes = await call('delete', `/api/bookings/${cancelledBooking.id}`, alice);

      expect(missingRes.status).toBe(404);
      expect(cancelledRes.status).toBe(409);
      expect(cancelledRes.body.message).toBe('Booking is not active.');
    });

    it('leaves the booking cancelled but the equipment booked when the second transaction fails', async () => {
      const booking = await insertBooking({ startAt: hoursFromNow(-1), endAt: hoursFromNow(1) });
      await setEquipmentStatus('booked');
      jest.spyOn(db, 'withTransaction').mockRejectedValueOnce(new Error('boom'));

      const res = await call('delete', `/api/bookings/${booking.id}`, alice);

      expect(res.status).toBe(500);
      expect((await getBooking(booking.id)).status).toBe('cancelled');
      expect((await getEquipment()).status).toBe('booked');
    });
  });
});
