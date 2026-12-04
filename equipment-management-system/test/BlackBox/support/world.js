const assert = require('node:assert/strict');
const { setWorldConstructor, World } = require('@cucumber/cucumber');
const request = require('supertest');
const bcrypt = require('bcrypt');
const system = require('./system');

const PASSWORD = 'Passw0rd!Test';
const roleOf = {
  admin: 'admin',
  manager: 'manager',
  technician: 'technician',
  technician2: 'technician',
  user: 'user',
  user2: 'user'
};
let passwordHash;

class ApiWorld extends World {
  constructor(options) {
    super(options);
    this.password = PASSWORD;
    this.app = null;
    this.users = {};
    this.equipment = {};
    this.me = null;
    this.response = null;
    this.booking = null;
    this.fault = null;
    this.job = null;
    this.jobs = {};
    this.access = {};
    this.sequence = 0;
  }

  call(method, url, { as = null, body } = {}) {
    let pending = request(this.app)[method.toLowerCase()](url);
    if (as) pending = pending.set('Authorization', `Bearer ${as.token}`);
    return body === undefined ? pending : pending.send(body);
  }

  async send(method, url, body) {
    this.response = await this.call(method, url, { as: this.me, body });
    return this.response;
  }

  async account(alias) {
    if (this.users[alias]) return this.users[alias];
    const role = roleOf[alias];
    assert.ok(role, `Unknown account "${alias}"`);
    const email = `${alias}@example.com`;
    const created = await system.helpers().createUser({ role, fullName: `Test ${alias}`, email });
    passwordHash = passwordHash || (await bcrypt.hash(PASSWORD, 4));
    await system.db().query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, created.id]);
    const res = await this.call('post', '/api/auth/login', { body: { email, password: PASSWORD } });
    assert.equal(res.status, 200, `Sign-in failed for ${alias}: ${JSON.stringify(res.body)}`);
    this.users[alias] = { id: created.id, email, token: res.body.data.token };
    return this.users[alias];
  }

  async signInAs(alias) {
    this.me = await this.account(alias);
  }

  async observer() {
    return this.me || this.account('admin');
  }

  async addEquipment({ code, name, location = 'Lab 1', status = 'available', category = null }) {
    this.sequence += 1;
    const finalCode = code || `GEN-${this.sequence}`;
    const item = await system.helpers().createEquipment({ code: finalCode, name: name || finalCode, location, status });
    if (category) await system.db().query('UPDATE equipment SET category = $1 WHERE id = $2', [category, item.id]);
    this.equipment[finalCode] = item;
    return item;
  }

  async item(code) {
    const { rows } = await system.db().query('SELECT * FROM equipment WHERE equipment_code = $1', [code]);
    return rows[0] || this.equipment[code];
  }

  async itemId(code) {
    const item = await this.item(code);
    assert.ok(item, `No equipment with code ${code}`);
    return Number(item.id);
  }

  async requireOk(pending, status) {
    const res = await pending;
    assert.equal(res.status, status, `Precondition failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.data;
  }
}

setWorldConstructor(ApiWorld);
