const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');
const time = require('../support/time');

const callers = ['anonymous', 'user', 'technician', 'manager', 'admin'];

const newEquipment = async (world) => Number((await world.addEquipment({})).id);

const othersBooking = async (world) => world.requireOk(
  world.call('post', '/api/bookings', {
    as: await world.account('user2'),
    body: {
      equipmentId: await newEquipment(world),
      startAt: time('tomorrow 09:00').toISOString(),
      endAt: time('tomorrow 10:00').toISOString()
    }
  }),
  201
);

const newFault = async (world) => world.requireOk(
  world.call('post', '/api/faults', {
    as: await world.account('user2'),
    body: { equipmentId: await newEquipment(world), description: 'Access check fault' }
  }),
  201
);

const newJob = async (world) => world.requireOk(
  world.call('post', '/api/maintenance', {
    as: await world.account('admin'),
    body: { equipmentId: await newEquipment(world), maintenanceType: 'check', scheduledAt: time('tomorrow 09:00').toISOString() }
  }),
  201
);

const actions = {
  'list users': async () => ['get', '/api/users'],
  'list equipment': async () => ['get', '/api/equipment'],
  'view availability': async () => ['get', '/api/equipment/availability'],
  'view an item': async (w) => ['get', `/api/equipment/${await newEquipment(w)}`],
  'add equipment': async (w) => {
    w.sequence += 1;
    return ['post', '/api/equipment', { equipmentCode: `NEW-${w.sequence}`, name: 'New item', location: 'Lab' }];
  },
  'update equipment': async (w) => ['put', `/api/equipment/${await newEquipment(w)}`, { name: 'Renamed' }],
  'change equipment status': async (w) => ['patch', `/api/equipment/${await newEquipment(w)}/status`, { status: 'out_of_service' }],
  'delete equipment': async (w) => ['delete', `/api/equipment/${await newEquipment(w)}`],
  'list bookings': async () => ['get', '/api/bookings'],
  'create a booking': async (w) => ['post', '/api/bookings', {
    equipmentId: await newEquipment(w),
    startAt: time('tomorrow 09:00').toISOString(),
    endAt: time('tomorrow 10:00').toISOString()
  }],
  "change another user's booking": async (w) => ['put', `/api/bookings/${(await othersBooking(w)).id}`, { purpose: 'Changed' }],
  "cancel another user's booking": async (w) => ['delete', `/api/bookings/${(await othersBooking(w)).id}`],
  'report a fault': async (w) => ['post', '/api/faults', { equipmentId: await newEquipment(w), description: 'Something broke' }],
  'list faults': async () => ['get', '/api/faults'],
  'update a fault': async (w) => ['patch', `/api/faults/${(await newFault(w)).id}`, { status: 'in_progress' }],
  'list maintenance': async () => ['get', '/api/maintenance'],
  'schedule maintenance': async (w) => ['post', '/api/maintenance', {
    equipmentId: await newEquipment(w),
    maintenanceType: 'check',
    scheduledAt: time('tomorrow 09:00').toISOString()
  }],
  'update maintenance': async (w) => ['patch', `/api/maintenance/${(await newJob(w)).id}`, { status: 'in_progress' }],
  'view the summary report': async () => ['get', '/api/reports/summary'],
  'view the maintenance activity report': async () => ['get', '/api/reports/maintenance-activity']
};

When('each kind of caller tries to {string}', async function (action) {
  assert.ok(actions[action], `Unknown action "${action}"`);
  this.access = {};
  for (const caller of callers) {
    const [method, url, body] = await actions[action](this);
    const as = caller === 'anonymous' ? null : await this.account(caller);
    this.access[caller] = (await this.call(method, url, { as, body })).status;
  }
});

Then('access is anonymous {word}, user {word}, technician {word}, manager {word} and admin {word}', function (anonymous, user, technician, manager, admin) {
  const expected = [anonymous, user, technician, manager, admin];
  const outcome = (status) => {
    if (status === 401 || status === 403) return 'refused';
    return status < 300 ? 'allowed' : `status-${status}`;
  };
  const checked = callers.filter((caller, i) => expected[i] !== 'any');
  assert.deepEqual(
    Object.fromEntries(checked.map((caller) => [caller, outcome(this.access[caller])])),
    Object.fromEntries(checked.map((caller) => [caller, expected[callers.indexOf(caller)]]))
  );
  if (expected[0] === 'refused') assert.equal(this.access.anonymous, 401);
});

Given('a registered account {string} with password {string}', async function (email, password) {
  await this.requireOk(
    this.call('post', '/api/auth/register', { body: { fullName: 'Registered Person', email, password } }),
    201
  );
});

Given('my account has been deactivated', async function () {
  await system.db().query('UPDATE users SET is_active = FALSE WHERE id = $1', [this.me.id]);
});

Given('my token has been tampered with', function () {
  this.me = { ...this.me, token: `${this.me.token}x` };
});

When('I register with full name {string}, email {string} and password {string}', async function (fullName, email, password) {
  await this.send('post', '/api/auth/register', { fullName, email, password });
});

When('I register asking for the role {string}', async function (role) {
  await this.send('post', '/api/auth/register', {
    fullName: 'Would Be Admin',
    email: 'sneaky@example.com',
    password: this.password,
    role
  });
});

When('I register with a password longer than 72 bytes', async function () {
  await this.send('post', '/api/auth/register', {
    fullName: 'Long Password',
    email: 'long@example.com',
    password: `Aa1!${'é'.repeat(40)}`
  });
});

When('I sign in with email {string} and password {string}', async function (email, password) {
  await this.send('post', '/api/auth/login', { email, password });
});

Then('I should receive a token for a {string}', function (role) {
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  assert.ok(this.response.body.data.token);
  assert.equal(this.response.body.data.user.role, role);
});

Then('the account {string} should have the role {string}', async function (email, role) {
  const res = await this.call('post', '/api/auth/login', { body: { email, password: this.password } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.user.role, role);
});

Then('the user list should not expose any password', function () {
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  assert.ok(this.response.body.data.length > 0);
  assert.ok(this.response.body.data.every((row) => !('password_hash' in row) && !('password' in row)));
});

Then('a freshly migrated database should have the roles {string}', function (expected) {
  assert.deepEqual(system.migratedRoles(), expected.split(',').map((role) => role.trim()).sort());
});
