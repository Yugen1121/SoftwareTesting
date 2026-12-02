/*
 * Integration tests for src/middleware/error.middleware.js (foreign key violations on delete)
 *
 * What is tested
 *   Deleting equipment through the API when other records still depend on it, so that a real
 *   PostgreSQL foreign key error reaches the error middleware.
 *
 * Methodologies used
 *   - Equivalence partitioning: equipment with a fault, a booking or a maintenance record, and
 *     equipment with no related records.
 *
 * Goal
 *   Prove the real database error is recognised and reported as a conflict, and that the
 *   equipment is kept.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const db = require('../../src/database/connection');
const app = require('../../src/app');
const { resetDatabase, createUser, createEquipment, hoursFromNow } = require('./helpers/db');

require('../../src/config/logger').silent = true;

describe('Error middleware integration tests', () => {
  let admin;
  let equipment;
  let token;

  const deleteEquipment = () => request(app)
    .delete(`/api/equipment/${equipment.id}`)
    .set('Authorization', `Bearer ${token}`);

  const equipmentCount = async () => {
    const { rows } = await db.query('SELECT id FROM equipment WHERE id = $1', [equipment.id]);
    return rows.length;
  };

  beforeEach(async () => {
    await resetDatabase();
    admin = await createUser({ role: 'admin', fullName: 'Ada Admin' });
    equipment = await createEquipment({ code: 'DEL-001', name: 'Projector' });
    token = jwt.sign({ sub: String(admin.id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  it.each([
    ['a fault', () => db.query(
      "INSERT INTO faults(equipment_id, reported_by, description, severity) VALUES($1, $2, 'It is broken', 'low')",
      [equipment.id, admin.id]
    )],
    ['a booking', () => db.query(
      'INSERT INTO bookings(equipment_id, user_id, start_at, end_at) VALUES($1, $2, $3, $4)',
      [equipment.id, admin.id, hoursFromNow(24), hoursFromNow(26)]
    )],
    ['a maintenance record', () => db.query(
      "INSERT INTO maintenance(equipment_id, maintenance_type, scheduled_at) VALUES($1, 'Inspection', $2)",
      [equipment.id, hoursFromNow(24)]
    )]
  ])('answers 409 when deleting equipment that has %s and keeps the equipment', async (_, addRecord) => {
    await addRecord();

    const res = await deleteEquipment();

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ success: false, message: 'This record cannot be deleted because other records depend on it.' });
    expect(await equipmentCount()).toBe(1);
  });

  it('still deletes equipment that nothing depends on', async () => {
    const res = await deleteEquipment();

    expect(res.status).toBe(200);
    expect(await equipmentCount()).toBe(0);
  });
});
