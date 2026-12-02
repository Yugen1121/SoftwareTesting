/*
 * Integration tests for the status side effects of src/services/booking.service.js
 *
 * What is tested
 *   create, update and cancel against a real PostgreSQL database, focusing on what they do to the
 *   equipment status and the status history: booking that covers the current time, booking in the
 *   future, moving a booking to cover now, and cancelling.
 *
 * Methodologies used
 *   - State transition testing: available -> booked on start, booked -> available on cancel.
 *   - Equivalence partitioning: bookings in the past, covering now, and in the future.
 *   - Fault injection: a failing equipment update must leave the booking unchanged (atomicity).
 *
 * Goal
 *   Prove every change to equipment status caused by a booking is recorded in the history with the
 *   acting user, and that cancelling is all-or-nothing.
 */
const db = require('../../src/database/connection');
const bookingService = require('../../src/services/booking.service');
const equipmentRepo = require('../../src/repositories/equipment.repository');
const { resetDatabase, createUser, createEquipment, hoursFromNow } = require('./helpers/db');

describe('Booking Service Integration Tests', () => {
  let alice;
  let bob;
  let staff;
  let equipment;

  const actor = (user, role = 'user') => ({ id: user.id, role });

  const getEquipment = async () => {
    const { rows } = await db.query('SELECT * FROM equipment WHERE id = $1', [equipment.id]);
    return rows[0];
  };

  const getHistory = async () => {
    const { rows } = await db.query(
      'SELECT * FROM equipment_status_history WHERE equipment_id = $1 ORDER BY id',
      [equipment.id]
    );
    return rows;
  };

  const getBooking = async (id) => {
    const { rows } = await db.query('SELECT * FROM bookings WHERE id = $1', [id]);
    return rows[0];
  };

  const book = (startHours, endHours, user = alice) =>
    bookingService.create(
      { equipmentId: equipment.id, startAt: hoursFromNow(startHours), endAt: hoursFromNow(endHours) },
      actor(user)
    );

  beforeEach(async () => {
    await resetDatabase();
    alice = await createUser({ role: 'user', fullName: 'Alice User' });
    bob = await createUser({ role: 'user', fullName: 'Bob User' });
    staff = await createUser({ role: 'technician', fullName: 'Terry Technician' });
    equipment = await createEquipment({ code: 'CAM-001', name: 'Camera' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('create', () => {
    it('marks the equipment booked and records who started the booking when it covers the current time', async () => {
      await book(-1, 2);

      expect((await getEquipment()).status).toBe('booked');
      const history = await getHistory();
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        old_status: 'available',
        new_status: 'booked',
        reason: 'Booking started',
        changed_by: alice.id
      });
    });

    it('leaves the equipment available and writes no history for a booking in the future', async () => {
      await book(24, 26);

      expect((await getEquipment()).status).toBe('available');
      expect(await getHistory()).toHaveLength(0);
    });
  });

  describe('update', () => {
    it('marks the equipment booked and records the change when a future booking is moved to cover now', async () => {
      const booking = await book(24, 26);

      await bookingService.update(
        booking.id,
        { startAt: hoursFromNow(-1), endAt: hoursFromNow(1) },
        actor(alice)
      );

      expect((await getEquipment()).status).toBe('booked');
      const history = await getHistory();
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ old_status: 'available', new_status: 'booked', changed_by: alice.id });
    });

    it('leaves the equipment available when a future booking stays in the future', async () => {
      const booking = await book(24, 26);

      await bookingService.update(booking.id, { endAt: hoursFromNow(30) }, actor(alice));

      expect((await getEquipment()).status).toBe('available');
      expect(await getHistory()).toHaveLength(0);
    });

    it('does not let a normal user change someone else\'s booking', async () => {
      const booking = await book(24, 26);

      await expect(
        bookingService.update(booking.id, { endAt: hoursFromNow(30) }, actor(bob))
      ).rejects.toMatchObject({ statusCode: 403 });
    });
  });

  describe('cancel', () => {
    it('releases the equipment and records who cancelled when the booking covers the current time', async () => {
      const booking = await book(-1, 2);

      const cancelled = await bookingService.cancel(booking.id, actor(staff, 'technician'));

      expect(cancelled.status).toBe('cancelled');
      expect((await getEquipment()).status).toBe('available');
      const history = await getHistory();
      expect(history).toHaveLength(2);
      expect(history[1]).toMatchObject({
        old_status: 'booked',
        new_status: 'available',
        reason: 'Booking cancelled',
        changed_by: staff.id
      });
    });

    it('does not touch the equipment when a future booking is cancelled', async () => {
      const booking = await book(24, 26);

      await bookingService.cancel(booking.id, actor(alice));

      expect((await getEquipment()).status).toBe('available');
      expect(await getHistory()).toHaveLength(0);
    });

    it('keeps the booking confirmed when the equipment step fails, so the two never disagree', async () => {
      const booking = await book(-1, 2);
      jest.spyOn(equipmentRepo, 'updateStatus').mockRejectedValueOnce(new Error('boom'));

      await expect(bookingService.cancel(booking.id, actor(alice))).rejects.toThrow('boom');

      expect((await getBooking(booking.id)).status).toBe('confirmed');
      expect((await getEquipment()).status).toBe('booked');
    });

    it('returns 404 for a booking that does not exist and 409 for one already cancelled', async () => {
      const booking = await book(24, 26);
      await bookingService.cancel(booking.id, actor(alice));

      await expect(bookingService.cancel(999999, actor(alice))).rejects.toMatchObject({ statusCode: 404 });
      await expect(bookingService.cancel(booking.id, actor(alice))).rejects.toMatchObject({ statusCode: 409 });
    });
  });
});
