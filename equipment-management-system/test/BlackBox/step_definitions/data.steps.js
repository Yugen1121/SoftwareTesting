const assert = require('node:assert/strict');
const { When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');

const savedRecords = async () => {
  const { rows } = await system.db().query(
    `SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM equipment) + (SELECT COUNT(*) FROM bookings)
          + (SELECT COUNT(*) FROM faults) + (SELECT COUNT(*) FROM maintenance) AS total`
  );
  return Number(rows[0].total);
};

When('I submit a {word} request to {string} with {string}', async function (method, url, template) {
  const body = template.includes('ITEM') ? template.replace('ITEM', String((await this.addEquipment({})).id)) : template;
  this.recordsBefore = await savedRecords();
  await this.send(method, url, JSON.parse(body.replace(/'/g, '"')));
});

When('I send malformed JSON to {string}', async function (url) {
  this.recordsBefore = await savedRecords();
  this.response = await this.call('post', url, { as: this.me })
    .set('Content-Type', 'application/json')
    .send('{"name": ');
});

When('the application is restarted', function () {
  this.app = system.freshApp();
});

Then('the response should use the standard error format', function () {
  const { body } = this.response;
  assert.equal(body.success, false);
  assert.equal(typeof body.message, 'string');
  assert.deepEqual(Object.keys(body).filter((key) => !['success', 'message', 'details'].includes(key)), []);
});

Then('nothing new should have been saved', async function () {
  assert.equal(await savedRecords(), this.recordsBefore);
});
