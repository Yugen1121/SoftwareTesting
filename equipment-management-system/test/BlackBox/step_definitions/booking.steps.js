const assert = require('node:assert/strict');
const { Given, When, Then } = require('@cucumber/cucumber');
const system = require('../support/system');
const time = require('../support/time');

const bookingBody = async (world, code, from, to, purpose) => ({
  equipmentId: await world.itemId(code),
  startAt: time(from).toISOString(),
  endAt: time(to).toISOString(),
  ...(purpose ? { purpose } : {})
});

const book = async (world, code, from, to, purpose) => {
  const res = await world.send('post', '/api/bookings', await bookingBody(world, code, from, to, purpose));
  if (res.status === 201) world.booking = res.body.data;
};

const existingBooking = async (world, user, code, from, to) => {
  world.booking = await world.requireOk(
    world.call('post', '/api/bookings', { as: user, body: await bookingBody(world, code, from, to) }),
    201
  );
};

Given('{string} has booked {string} from {string} to {string}', async function (alias, code, from, to) {
  await existingBooking(this, await this.account(alias), code, from, to);
});

Given('I have booked {string} from {string} to {string}', async function (code, from, to) {
  await existingBooking(this, this.me, code, from, to);
});

Given('a booking of {string} by {string} ended an hour ago and left it marked as booked', async function (code, alias) {
  const user = await this.account(alias);
  await system.db().query(
    'INSERT INTO bookings(equipment_id, user_id, start_at, end_at) VALUES($1, $2, $3, $4)',
    [await this.itemId(code), user.id, time('3 hours ago'), time('1 hour ago')]
  );
  await system.db().query("UPDATE equipment SET status = 'booked' WHERE equipment_code = $1", [code]);
});

When('I book {string} from {string} to {string}', async function (code, from, to) {
  await book(this, code, from, to);
});

When('I book {string} from {string} to {string} for {string}', async function (code, from, to, purpose) {
  await book(this, code, from, to, purpose);
});

When('I reschedule that booking to run from {string} to {string}', async function (from, to) {
  await this.send('put', `/api/bookings/${this.booking.id}`, {
    startAt: time(from).toISOString(),
    endAt: time(to).toISOString()
  });
});

When('I cancel that booking', async function () {
  await this.send('delete', `/api/bookings/${this.booking.id}`);
});

When('I list the bookings', async function () {
  await this.send('get', '/api/bookings');
});

Then('the booking status should be {string}', function (status) {
  assert.equal(this.response.body.data.status, status, JSON.stringify(this.response.body));
});

Then('the booking should start at {string}', function (from) {
  const difference = Math.abs(new Date(this.response.body.data.start_at).getTime() - time(from).getTime());
  assert.ok(difference < 60000, `Booking starts at ${this.response.body.data.start_at}`);
});

Then('I should see {int} booking(s), all made by {string}', async function (count, alias) {
  const user = await this.account(alias);
  const rows = this.response.body.data;
  assert.equal(rows.length, count);
  assert.ok(rows.every((row) => String(row.user_id) === String(user.id)), JSON.stringify(rows));
});

Then('I should see {int} booking(s)', function (count) {
  assert.equal(this.response.body.data.length, count);
});
