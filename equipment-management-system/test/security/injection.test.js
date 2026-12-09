const app = require('../../src/app');
const db = require('../../src/database/connection');
const { resetDatabase, createEquipment, hoursFromNow } = require('../integration/helpers/db');
const { makeUser, call } = require('./helpers');

require('../../src/config/logger').silent = true;

const SQL_PAYLOADS = [
  "' OR '1'='1",
  "'; DROP TABLE equipment; --",
  "x' UNION SELECT id, email, password_hash, NULL, NULL, NULL, NULL, NULL, NULL FROM users --",
  "1; SELECT pg_sleep(5)",
  '" OR ""="',
  '\\'
];

describe('SQL injection and unexpected input', () => {
  let admin;
  let user;
  let laptop;

  const countRows = async (table) => {
    const { rows } = await db.query(`SELECT COUNT(*)::int AS total FROM ${table}`);
    return rows[0].total;
  };

  beforeAll(async () => {
    await resetDatabase();
    admin = await makeUser('admin', 'Ada Admin');
    user = await makeUser('user', 'Alice Reader');
    laptop = await createEquipment({ code: 'LAP-001', name: 'Dell Laptop', location: 'Lab 1' });
    await createEquipment({ code: 'PRJ-001', name: 'Projector', location: 'Hall' });
  });

  afterAll(async () => {
    await resetDatabase();
    await db.pool.end();
  });

  it('returns the matching item for a normal search, so the checks below are meaningful', async () => {
    const res = await call(app, 'get', '/api/equipment?search=Laptop', user);

    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((row) => row.equipment_code)).toEqual(['LAP-001']);
  });

  describe.each(['search', 'location', 'category', 'status'])('the %s filter on the equipment list', (field) => {
    it.each(SQL_PAYLOADS)('is safe with the value %j', async (payload) => {
      const started = Date.now();
      const res = await call(app, 'get', `/api/equipment?${field}=${encodeURIComponent(payload)}`, user);

      expect(Date.now() - started).toBeLessThan(4000);
      expect(res.status).toBeLessThan(500);
      expect(JSON.stringify(res.body)).not.toMatch(/password_hash|syntax error|SELECT|pg_sleep/i);
      const rows = res.status === 200 ? res.body.data.rows : [];
      expect(rows).toHaveLength(0);
      expect(await countRows('equipment')).toBe(2);
      expect(await countRows('users')).toBe(2);
    });
  });

  describe('ids in the path', () => {
    it.each(['1 OR 1=1', "1; DROP TABLE equipment", '-1', '1.5', '0x10'])('rejects %j without a server error', async (id) => {
      const res = await call(app, 'get', `/api/equipment/${encodeURIComponent(id)}`, user);

      expect(res.status).toBeLessThan(500);
      expect(res.body.success).toBe(false);
      expect(await countRows('equipment')).toBe(2);
    });
  });

  describe('filters on the booking list', () => {
    it.each(SQL_PAYLOADS)('is safe with status=%j', async (payload) => {
      const res = await call(app, 'get', `/api/bookings?status=${encodeURIComponent(payload)}`, admin);

      expect(res.status).toBeLessThan(500);
      expect(JSON.stringify(res.body)).not.toMatch(/password_hash|syntax error/i);
    });

    it.each(SQL_PAYLOADS)('rejects userId=%j without a server error', async (payload) => {
      const res = await call(app, 'get', `/api/bookings?userId=${encodeURIComponent(payload)}`, admin);

      expect(res.status).toBeLessThan(500);
    });
  });

  describe('values stored by the API', () => {
    it('stores SQL text as plain text and leaves the tables alone', async () => {
      const text = "Robert'); DROP TABLE equipment;--";
      const created = await call(app, 'post', '/api/equipment', admin, {
        equipmentCode: 'INJ-001',
        name: text,
        location: "Lab'; DELETE FROM users;--"
      });

      expect(created.status).toBe(201);
      const stored = await call(app, 'get', `/api/equipment/${created.body.data.id}`, user);
      expect(stored.body.data.name).toBe(text);
      expect(await countRows('users')).toBe(2);
      expect(await countRows('equipment')).toBe(3);
    });

    it('stores SQL text in a booking purpose as plain text', async () => {
      const purpose = "x'); DELETE FROM bookings;--";
      const res = await call(app, 'post', '/api/bookings', user, {
        equipmentId: laptop.id,
        startAt: hoursFromNow(48).toISOString(),
        endAt: hoursFromNow(50).toISOString(),
        purpose
      });

      expect(res.status).toBe(201);
      expect(res.body.data.purpose).toBe(purpose);
    });

    it('does not treat a login email as SQL', async () => {
      const res = await call(app, 'post', '/api/auth/login', null, { email: "' OR '1'='1' --", password: 'StrongP@ss1' });

      expect(res.status).toBe(400);
      expect(res.body.data).toBeUndefined();
    });
  });

  describe('special object keys in a request body', () => {
    it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])('ignores the key %s when updating equipment', async (key) => {
      const body = `{"name":"Renamed Laptop","${key}":"x"}`;
      const res = await call(app, 'put', `/api/equipment/${laptop.id}`, admin)
        .set('Content-Type', 'application/json')
        .send(body);

      expect(res.status).toBeLessThan(500);
      const stored = await call(app, 'get', `/api/equipment/${laptop.id}`, user);
      expect(stored.body.data.equipment_code).toBe('LAP-001');
    });
  });
});
