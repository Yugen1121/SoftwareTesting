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
});
