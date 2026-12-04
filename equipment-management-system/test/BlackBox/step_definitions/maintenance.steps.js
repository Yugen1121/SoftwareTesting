const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');
const time = require('../support/time');

const jobBody = async (world, type, code, when) => ({
  equipmentId: await world.itemId(code),
  maintenanceType: type,
  description: `${type} of ${code}`,
  scheduledAt: time(when).toISOString()
});

const schedule = async (world, body) => {
  const res = await world.send('post', '/api/maintenance', body);
  if (res.status === 201) world.job = res.body.data;
};

Given('{string} maintenance is already scheduled on {string} for {string}', async function (type, code, when) {
  this.job = await this.requireOk(
    this.call('post', '/api/maintenance', { as: await this.account('manager'), body: await jobBody(this, type, code, when) }),
    201
  );
  this.jobs[type] = this.job;
});

Given('{string} maintenance on {string} is assigned to {string}', async function (type, code, alias) {
  const body = await jobBody(this, type, code, 'tomorrow 09:00');
  body.technicianId = Number((await this.account(alias)).id);
  this.job = await this.requireOk(
    this.call('post', '/api/maintenance', { as: await this.account('manager'), body }),
    201
  );
});

Given('the following past and future maintenance records exist for {string}:', async function (code, table) {
  for (const row of table.hashes()) {
    await system.db().query(
      'INSERT INTO maintenance(equipment_id, maintenance_type, description, scheduled_at, status) VALUES($1, $2, $3, $4, $5)',
      [await this.itemId(code), row.job, row.job, time(row.when), row.status]
    );
  }
});

When('I schedule {string} maintenance on {string} for {string}', async function (type, code, when) {
  await schedule(this, await jobBody(this, type, code, when));
});

When('I schedule {string} maintenance on {string} for {string} assigned to {string}', async function (type, code, when, alias) {
  const body = await jobBody(this, type, code, when);
  body.technicianId = Number((await this.account(alias)).id);
  await schedule(this, body);
});

When('I list the overdue maintenance', async function () {
  await this.send('get', '/api/maintenance?overdue=true');
});

When('I mark that job as {string}', async function (status) {
  await this.send('patch', `/api/maintenance/${this.job.id}`, { status });
});

When('I mark the {string} job as {string}', async function (type, status) {
  assert.ok(this.jobs[type], `No "${type}" job has been scheduled`);
  await this.send('patch', `/api/maintenance/${this.jobs[type].id}`, { status });
});

When('I move that job to {string}', async function (when) {
  await this.send('patch', `/api/maintenance/${this.job.id}`, { scheduledAt: time(when).toISOString() });
});

Then('the job status should be {string}', function (status) {
  assert.equal(this.response.body.data.status, status, JSON.stringify(this.response.body));
});

Then('the job should be assigned to {string}', async function (alias) {
  assert.equal(String(this.response.body.data.technician_id), String((await this.account(alias)).id));
});

Then('the job should record when it was completed', function () {
  assert.ok(this.response.body.data.completed_at);
});

Then('the overdue jobs should be {string}', function (expected) {
  const wanted = expected.split(',').map((text) => text.trim()).filter(Boolean).sort();
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  assert.deepEqual(this.response.body.data.map((row) => row.description).sort(), wanted);
});

Then('{int} maintenance record(s) should exist', async function (count) {
  const { rows } = await system.db().query('SELECT COUNT(*)::int AS total FROM maintenance');
  assert.equal(rows[0].total, count);
});
