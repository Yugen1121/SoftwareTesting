const assert = require('node:assert/strict');
const { When, Then } = require('@cucumber/cucumber');

const summaryFields = {
  'total equipment': (data) => data.equipment.total,
  'available equipment': (data) => data.equipment.available,
  'booked equipment': (data) => data.equipment.booked,
  'equipment under maintenance': (data) => data.equipment.under_maintenance,
  'equipment out of service': (data) => data.equipment.out_of_service,
  'outstanding faults': (data) => data.outstandingFaults,
  'overdue maintenance': (data) => data.overdueMaintenance,
  'active bookings': (data) => data.activeBookings
};

const byStatus = (rows) => Object.fromEntries(rows.map((row) => [row.status, Number(row.count)]));

When('I view the summary report', async function () {
  await this.send('get', '/api/reports/summary');
});

When('I view the maintenance activity report', async function () {
  await this.send('get', '/api/reports/maintenance-activity');
});

When('I view equipment availability', async function () {
  await this.send('get', '/api/equipment/availability');
});

Then('the summary should show:', function (table) {
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  for (const [metric, value] of Object.entries(table.rowsHash())) {
    assert.ok(summaryFields[metric], `Unknown metric "${metric}"`);
    assert.equal(summaryFields[metric](this.response.body.data), Number(value), metric);
  }
});

Then('the counts by status should be:', function (table) {
  assert.equal(this.response.status, 200, JSON.stringify(this.response.body));
  assert.deepEqual(byStatus(this.response.body.data), byStatus(table.hashes()));
});
