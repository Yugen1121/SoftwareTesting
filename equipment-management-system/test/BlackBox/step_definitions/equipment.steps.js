const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');

const codes = (text) => text.split(',').map((code) => code.trim()).filter(Boolean).sort();

Given('{int} pieces of equipment exist', async function (count) {
  for (let i = 0; i < count; i += 1) await this.addEquipment({});
});

When('I add equipment with:', async function (table) {
  await this.send('post', '/api/equipment', table.rowsHash());
});

When('I search equipment with {string}', async function (query) {
  await this.send('get', `/api/equipment?${query}`);
});

When('I update equipment {string} with:', async function (code, table) {
  await this.send('put', `/api/equipment/${await this.itemId(code)}`, table.rowsHash());
});

When('I delete equipment {string}', async function (code) {
  await this.send('delete', `/api/equipment/${await this.itemId(code)}`);
});

When('I view equipment with id {string}', async function (id) {
  await this.send('get', `/api/equipment/${id}`);
});

When('I change the status of {string} to {string} with reason {string}', async function (code, status, reason) {
  await this.send('patch', `/api/equipment/${await this.itemId(code)}/status`, { status, reason });
});

Then('the equipment results should be {string}', function (expected) {
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  assert.deepEqual(this.response.body.data.rows.map((row) => row.equipment_code).sort(), codes(expected));
});

Then('page {int} should hold {int} of {int} items', function (page, shown, total) {
  const { data } = this.response.body;
  assert.deepEqual([data.page, data.rows.length, data.total], [page, shown, total]);
});

Then('equipment {string} should be recorded with:', async function (code, table) {
  const res = await this.call('get', `/api/equipment/${await this.itemId(code)}`, { as: await this.observer() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  for (const [field, value] of Object.entries(table.rowsHash())) assert.equal(res.body.data[field], value, field);
});

Then('equipment {string} should still exist', async function (code) {
  assert.ok(await this.item(code));
  const res = await this.call('get', `/api/equipment/${await this.itemId(code)}`, { as: await this.observer() });
  assert.equal(res.status, 200);
});

Then('equipment {string} should no longer exist', async function (code) {
  const res = await this.call('get', `/api/equipment/${Number(this.equipment[code].id)}`, { as: await this.observer() });
  assert.equal(res.status, 404, JSON.stringify(res.body));
});
