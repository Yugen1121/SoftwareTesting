/*
 * Integration tests for src/services/equipment.service.js and src/repositories/equipment.repository.js
 * (deleting equipment that has history, and the search filters)
 *
 * What is tested
 *   remove: deleting equipment that has faults, bookings or maintenance is refused with a clear
 *   409; deleting unused equipment works. list: the % and _ characters in search, location and
 *   category are matched literally instead of acting as SQL wildcards.
 *
 * Methodologies used
 *   - Equivalence partitioning: equipment with and without related records.
 *   - Error guessing: SQL LIKE wildcard characters in user-supplied search text.
 *
 * Goal
 *   Prove a foreign-key failure is reported to the client as a helpful conflict, and that search
 *   text cannot widen a query by accident.
 */
const db = require('../../src/database/connection');
const equipmentService = require('../../src/services/equipment.service');
const { resetDatabase, createUser, createEquipment, hoursFromNow } = require('./helpers/db');

describe('Equipment Service Integration Tests', () => {
  let alice;

  const page = { limit: 20, offset: 0 };
  const codes = async (filters) => (await equipmentService.list({ ...page, ...filters })).rows.map((row) => row.equipment_code).sort();

  beforeEach(async () => {
    await resetDatabase();
    alice = await createUser({ role: 'user', fullName: 'Alice User' });
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  describe('remove', () => {
    it('deletes equipment that has no related records', async () => {
      const item = await createEquipment({ code: 'FREE-1' });

      await expect(equipmentService.remove(item.id)).resolves.toEqual({ deleted: true });

      const { rows } = await db.query('SELECT id FROM equipment WHERE id = $1', [item.id]);
      expect(rows).toHaveLength(0);
    });

    it.each([
      ['a fault', (item) => db.query(
        "INSERT INTO faults(equipment_id, reported_by, description, severity) VALUES($1, $2, 'It is broken', 'low')",
        [item.id, alice.id]
      )],
      ['a booking', (item) => db.query(
        'INSERT INTO bookings(equipment_id, user_id, start_at, end_at) VALUES($1, $2, $3, $4)',
        [item.id, alice.id, hoursFromNow(24), hoursFromNow(26)]
      )],
      ['a maintenance record', (item) => db.query(
        "INSERT INTO maintenance(equipment_id, maintenance_type, scheduled_at) VALUES($1, 'Inspection', $2)",
        [item.id, hoursFromNow(24)]
      )]
    ])('refuses to delete equipment that has %s with a 409 and keeps it', async (_, addRecord) => {
      const item = await createEquipment({ code: 'USED-1' });
      await addRecord(item);

      await expect(equipmentService.remove(item.id)).rejects.toMatchObject({
        statusCode: 409,
        message: 'Equipment cannot be deleted because it has bookings, faults or maintenance records.'
      });

      const { rows } = await db.query('SELECT id FROM equipment WHERE id = $1', [item.id]);
      expect(rows).toHaveLength(1);
    });

    it('returns 404 for equipment that does not exist', async () => {
      await expect(equipmentService.remove(999999)).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('list wildcard handling', () => {
    it('matches an underscore in search literally', async () => {
      await createEquipment({ code: 'W-1', name: 'Cable_A' });
      await createEquipment({ code: 'W-2', name: 'CableXA' });

      expect(await codes({ search: 'e_A' })).toEqual(['W-1']);
    });

    it('matches a percent sign in search literally', async () => {
      await createEquipment({ code: 'W-1', name: 'Pump 100%' });
      await createEquipment({ code: 'W-2', name: 'Pump 1000' });

      expect(await codes({ search: '100%' })).toEqual(['W-1']);
    });

    it('matches wildcard characters in location literally', async () => {
      await createEquipment({ code: 'W-1', location: 'Lab_1' });
      await createEquipment({ code: 'W-2', location: 'LabX1' });

      expect(await codes({ location: 'Lab_1' })).toEqual(['W-1']);
    });

    it('still finds partial matches for ordinary text', async () => {
      await createEquipment({ code: 'W-1', name: 'Dell Laptop' });
      await createEquipment({ code: 'W-2', name: 'Projector' });

      expect(await codes({ search: 'lap' })).toEqual(['W-1']);
    });
  });
});
