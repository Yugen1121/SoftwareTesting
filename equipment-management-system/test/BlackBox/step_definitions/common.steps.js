const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');

const history = async (world, code) => {
  const { rows } = await system.db().query(
    'SELECT * FROM equipment_status_history WHERE equipment_id = $1 ORDER BY id',
    [await world.itemId(code)]
  );
  return rows;
};

Given('the following equipment exists:', async function (table) {
  for (const row of table.hashes()) await this.addEquipment(row);
});

Given('equipment {string} exists with status {string}', async function (code, status) {
  await this.addEquipment({ code, status });
});

Given('I am signed in as {string}', async function (alias) {
  await this.signInAs(alias);
});

Given('I am not signed in', function () {
  this.me = null;
});

When('I send a {word} request to {string}', async function (method, url) {
  await this.send(method, url);
});

Then('the response status should be {int}', function (status) {
  assert.equal(this.response.status, status, JSON.stringify(this.response.body));
});

Then('the error message should be {string}', function (message) {
  assert.equal(this.response.body.success, false);
  assert.equal(this.response.body.message, message);
});

Then('the error message should contain {string}', function (text) {
  assert.equal(this.response.body.success, false);
  assert.ok(this.response.body.message.includes(text), `Message was "${this.response.body.message}"`);
});

Then('the validation details should mention {string}', function (text) {
  assert.equal(this.response.body.message, 'Validation failed.', JSON.stringify(this.response.body));
  assert.ok(this.response.body.details.some((detail) => detail.includes(text)), JSON.stringify(this.response.body.details));
});

Then('equipment {string} should have status {string}', async function (code, status) {
  const res = await this.call('get', `/api/equipment/${await this.itemId(code)}`, { as: await this.observer() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, status);
});

Then('the status history for {string} should have {int} entries', async function (code, count) {
  assert.equal((await history(this, code)).length, count);
});

Then('the status history for {string} should end with {string} to {string} by {string}', async function (code, from, to, alias) {
  const last = (await history(this, code)).pop();
  assert.ok(last, `No status history for ${code}`);
  assert.deepEqual(
    [last.old_status, last.new_status, String(last.changed_by)],
    [from, to, String((await this.account(alias)).id)]
  );
});

Then('the latest status history reason for {string} should be {string}', async function (code, reason) {
  const last = (await history(this, code)).pop();
  assert.ok(last, `No status history for ${code}`);
  assert.equal(last.reason, reason);
});
