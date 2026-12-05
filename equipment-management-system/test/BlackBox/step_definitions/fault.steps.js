const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');

const report = async (world, equipmentId, description, severity) => {
  const res = await world.send('post', '/api/faults', { equipmentId, description, ...(severity ? { severity } : {}) });
  if (res.status === 201) world.fault = res.body.data;
};

const updateFault = async (world, changes) => {
  const res = await world.send('patch', `/api/faults/${world.fault.id}`, changes);
  if (res.status === 200) world.fault = res.body.data;
};

Given('{string} has reported a fault on {string} saying {string}', async function (alias, code, description) {
  this.fault = await this.requireOk(
    this.call('post', '/api/faults', {
      as: await this.account(alias),
      body: { equipmentId: await this.itemId(code), description }
    }),
    201
  );
});

Given('that fault has been marked as {string}', async function (status) {
  this.fault = await this.requireOk(
    this.call('patch', `/api/faults/${this.fault.id}`, { as: await this.account('technician'), body: { status } }),
    200
  );
});

When('I report a fault on {string} saying {string}', async function (code, description) {
  await report(this, await this.itemId(code), description);
});

When('I report a fault on {string} saying {string} with severity {string}', async function (code, description, severity) {
  await report(this, await this.itemId(code), description, severity);
});

When('I report a fault on equipment that does not exist', async function () {
  await report(this, 999999, 'Nothing there to break');
});

When('I list the faults with status {string}', async function (status) {
  await this.send('get', `/api/faults?status=${status}`);
});

When('I assign that fault to {string}', async function (alias) {
  await updateFault(this, { assignedTo: Number((await this.account(alias)).id) });
});

When('I mark that fault as {string}', async function (status) {
  await updateFault(this, { status });
});

Then('the fault status should be {string}', function (status) {
  assert.equal(this.response.body.data.status, status, JSON.stringify(this.response.body));
});

Then('the fault severity should be {string}', function (severity) {
  assert.equal(this.response.body.data.severity, severity);
});

Then('the fault should be recorded as reported by {string}', async function (alias) {
  assert.equal(String(this.response.body.data.reported_by), String((await this.account(alias)).id));
});

Then('the fault should be assigned to {string}', async function (alias) {
  assert.equal(String(this.fault.assigned_to), String((await this.account(alias)).id));
});

Then('the fault should record when it was resolved', function () {
  assert.ok(this.response.body.data.resolved_at);
});

Then('the fault should have no resolved date', function () {
  assert.equal(this.response.body.data.resolved_at, null);
});

Then('the faults listed should be {string}', function (expected) {
  const wanted = expected.split(',').map((text) => text.trim()).sort();
  assert.deepEqual(this.response.body.data.map((row) => row.description).sort(), wanted);
});

Then('{int} fault(s) should be recorded', async function (count) {
  const { rows } = await system.db().query('SELECT COUNT(*)::int AS total FROM faults');
  assert.equal(rows[0].total, count);
});
