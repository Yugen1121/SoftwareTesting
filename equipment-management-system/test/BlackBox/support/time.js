const HOUR = 60 * 60 * 1000;
const dayOffsets = { yesterday: -1, today: 0, tomorrow: 1 };

module.exports = (text) => {
  let match = /^(\d+) (hour|day)s? ago$/.exec(text);
  if (match) return new Date(Date.now() - Number(match[1]) * (match[2] === 'day' ? 24 : 1) * HOUR);

  match = /^in (\d+) (hour|day)s?$/.exec(text);
  if (match) return new Date(Date.now() + Number(match[1]) * (match[2] === 'day' ? 24 : 1) * HOUR);

  match = /^(yesterday|today|tomorrow) (\d{2}):(\d{2})$/.exec(text);
  if (match) {
    const date = new Date();
    date.setDate(date.getDate() + dayOffsets[match[1]]);
    date.setHours(Number(match[2]), Number(match[3]), 0, 0);
    return date;
  }

  throw new Error(`Unrecognised time: "${text}"`);
};
