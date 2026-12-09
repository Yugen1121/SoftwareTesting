const fs = require('fs');

const HASHING = ['Sign in', 'Register account'];
const RACE_LABEL = 'Book the contested slot';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [header, ...body] = rows;
  return body.map((values) => Object.fromEntries(header.map((name, i) => [name, values[i]])));
}

function readResults(file) {
  const rows = parseCsv(fs.readFileSync(file, 'utf8')).filter((row) => row.label);
  const setUpEnd = rows
    .filter((row) => row.threadName.startsWith('Setup:'))
    .reduce((latest, row) => Math.max(latest, Number(row.timeStamp) + Number(row.elapsed)), 0);
  const samples = rows
    .filter((row) => !row.label.startsWith('Setup:'))
    .map((row) => ({
      start: Number(row.timeStamp),
      elapsed: Number(row.elapsed),
      label: row.label,
      code: row.responseCode,
      ok: row.success === 'true',
      bytes: Number(row.bytes),
      users: Number(row.allThreads)
    }));
  return { samples, setUpEnd };
}

const percentile = (sorted, p) => (sorted.length ? sorted[Math.max(0, Math.ceil(p / 100 * sorted.length) - 1)] : 0);

function stats(samples, seconds) {
  const times = samples.map((s) => s.elapsed).sort((a, b) => a - b);
  const errors = samples.filter((s) => !s.ok).length;
  let first = Infinity;
  let last = -Infinity;
  for (const s of samples) {
    first = Math.min(first, s.start);
    last = Math.max(last, s.start + s.elapsed);
  }
  const duration = seconds || (samples.length ? (last - first) / 1000 : 0);
  return {
    requests: samples.length,
    errors,
    errorPercent: samples.length ? errors / samples.length * 100 : 0,
    perSecond: duration ? samples.length / duration : 0,
    average: samples.length ? times.reduce((a, b) => a + b, 0) / times.length : 0,
    median: percentile(times, 50),
    p90: percentile(times, 90),
    p95: percentile(times, 95),
    p99: percentile(times, 99),
    max: times.length ? times[times.length - 1] : 0
  };
}

const groupBy = (items, key) => items.reduce((groups, item) => {
  (groups[key(item)] = groups[key(item)] || []).push(item);
  return groups;
}, {});

const ordinary = (samples) => samples.filter((s) => !HASHING.includes(s.label));
const hashing = (samples) => samples.filter((s) => HASHING.includes(s.label));

function readMonitor(file) {
  if (!fs.existsSync(file)) return [];
  return parseCsv(fs.readFileSync(file, 'utf8')).map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)])));
}

function serverFigures(monitor, from, to) {
  const rows = monitor.filter((m) => m.timestamp >= from && m.timestamp < to);
  if (!rows.length) return null;
  const max = (key) => Math.max(...rows.map((m) => m[key]));
  return {
    cpuAveragePercent: Math.round(rows.reduce((a, m) => a + m.cpuPercent, 0) / rows.length),
    memoryMaxMb: max('rssMb'),
    loopDelayP99MaxMs: max('loopDelayP99Ms'),
    poolWaitingMax: max('poolWaiting')
  };
}

function serverErrors(file) {
  const counts = {};
  if (!fs.existsSync(file)) return counts;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const entry = JSON.parse(line);
      if (entry.status >= 500) counts[entry.message] = (counts[entry.message] || 0) + 1;
    } catch {
      continue;
    }
  }
  return counts;
}

function window(samples, monitor, name, from, to) {
  const inside = samples.filter((s) => s.start >= from && s.start < to);
  return {
    name,
    users: inside.reduce((most, s) => Math.max(most, s.users), 0),
    ...stats(ordinary(inside), (to - from) / 1000),
    totalRequests: inside.length,
    totalErrorPercent: inside.length ? inside.filter((s) => !s.ok).length / inside.length * 100 : 0,
    server: serverFigures(monitor, from, to)
  };
}

const under = (name, actual, limit, unit = 'ms') => ({
  rule: `${name} under ${limit} ${unit}`,
  actual: `${Math.round(actual * 100) / 100} ${unit}`,
  passed: actual < limit
});

const exactly = (name, actual, expected) => ({
  rule: `${name} is ${expected}`,
  actual: String(actual),
  passed: actual === expected
});

function analyse(test, { jtl, monitorFile, serverLog, settings, confirmedBookings }) {
  const { samples, setUpEnd } = readResults(jtl);
  if (!samples.length) throw new Error('JMeter recorded no requests.');
  const monitor = readMonitor(monitorFile);
  const start = setUpEnd || samples.reduce((first, s) => Math.min(first, s.start), Infinity);
  const end = samples.reduce((last, s) => Math.max(last, s.start + s.elapsed), 0);

  const overall = stats(samples);
  const normal = stats(ordinary(samples));
  const passwords = stats(hashing(samples));
  const byLabel = Object.entries(groupBy(samples, (s) => s.label)).map(([label, list]) => ({
    label,
    ...stats(list, (end - start) / 1000),
    averageKb: list.reduce((a, s) => a + s.bytes, 0) / list.length / 1024
  })).sort((a, b) => b.p95 - a.p95);
  const failures = Object.entries(groupBy(samples.filter((s) => !s.ok), (s) => `${s.label} -> ${s.code}`))
    .map(([what, list]) => ({ what, count: list.length }))
    .sort((a, b) => b.count - a.count);

  const timeline = [];
  for (let from = start, minute = 1; from < end - 5000; from += 60000, minute += 1) {
    const to = Math.min(from + 60000, end);
    const row = window(samples, monitor, `Minute ${minute}`, from, to);
    row.lists = ['List faults', 'List maintenance', 'List own bookings'].map((label) => {
      const list = samples.filter((s) => s.label === label && s.start >= from && s.start < to);
      return {
        label,
        p95: stats(list).p95,
        averageKb: list.length ? list.reduce((a, s) => a + s.bytes, 0) / list.length / 1024 : 0
      };
    });
    timeline.push(row);
  }

  const result = {
    test,
    startedAt: new Date(start).toISOString(),
    seconds: Math.round((end - start) / 1000),
    overall,
    exceptPasswordRequests: normal,
    passwordRequests: passwords,
    byLabel,
    failures,
    serverErrors: serverErrors(serverLog),
    server: serverFigures(monitor, start, end + 2000),
    timeline,
    checks: [],
    phases: []
  };

  if (test === 'smoke') {
    result.checks = [
      exactly('Number of failed requests', overall.errors, 0),
      under('p95 (except sign-in and register)', normal.p95, 300),
      under('p95 (sign-in and register)', passwords.p95, 1500)
    ];
  }
  if (test === 'load') {
    result.checks = [
      under('p95 (except sign-in)', normal.p95, 500),
      under('p99 (except sign-in)', normal.p99, 1000),
      under('Error rate', overall.errorPercent, 1, '%'),
      under('p95 (sign-in)', passwords.p95, 1500)
    ];
  }
  if (test === 'spike') {
    const phase = settings.phaseSeconds * 1000;
    result.phases = ['Before the spike', 'During the spike', 'Recovery'].map((name, i) =>
      window(samples, monitor, name, start + i * phase, start + (i + 1) * phase));
    result.checks = [
      under('Error rate', overall.errorPercent, 1, '%'),
      under('p95 in the recovery minute (except sign-in)', result.phases[2].p95, 500)
    ];
  }
  if (test === 'stress') {
    const step = settings.stepSeconds * 1000;
    result.phases = [1, 2, 3, 4].map((number) =>
      window(samples, monitor, `Step ${number}`, start + (number - 1) * step, start + number * step));
    const broken = result.phases.find((p) => p.p95 > 1000 || p.totalErrorPercent > 5);
    result.breakingPoint = broken
      ? `${broken.name} (${broken.users} users): p95 ${broken.p95} ms, errors ${broken.totalErrorPercent.toFixed(2)}%`
      : 'Not reached: every step kept p95 at or below 1 s and errors at or below 5%';
  }
  if (test === 'booking-race') {
    const race = samples.filter((s) => s.label === RACE_LABEL);
    const count = (match) => race.filter((s) => match(s.code)).length;
    result.checks = [
      exactly('Booking attempts', race.length, settings.users),
      exactly('Responses with 201 Created', count((c) => c === '201'), 1),
      exactly('Responses with 409 Conflict', count((c) => c === '409'), settings.users - 1),
      exactly('Responses with a 5xx server error', count((c) => /^5/.test(c)), 0),
      exactly('Confirmed bookings in the database', confirmedBookings, 1)
    ];
    const times = race.map((s) => s.start);
    result.releasedWithinMs = Math.max(...times) - Math.min(...times);
  }
  return result;
}

const fixed = (value, places = 0) => Number(value).toFixed(places);

function toMarkdown(result) {
  const lines = [`# ${result.test} results`, '', `Started ${result.startedAt}, lasted ${result.seconds} s.`, ''];
  if (result.checks.length) {
    lines.push('| Pass rule | Measured | Result |', '|---|---|---|');
    for (const c of result.checks) lines.push(`| ${c.rule} | ${c.actual} | ${c.passed ? 'PASS' : 'FAIL'} |`);
    lines.push('');
  }
  if (result.releasedWithinMs !== undefined) lines.push(`All booking requests were sent within ${result.releasedWithinMs} ms of each other.`, '');
  if (result.breakingPoint) lines.push(`Breaking point: ${result.breakingPoint}.`, '');
  lines.push(`Total: ${result.overall.requests} requests, ${fixed(result.overall.perSecond, 1)} per second, ${result.overall.errors} failed (${fixed(result.overall.errorPercent, 2)}%).`, '');

  const phaseTable = (title, rows) => {
    if (!rows.length) return;
    lines.push(`## ${title}`, '', 'Times exclude sign-in. Server figures come from the server process.', '');
    lines.push('| Window | Users | Requests/s | p95 ms | p99 ms | Errors % | Server CPU % | Memory MB | Event loop delay ms | Waiting for a DB connection |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const p of rows) {
      const s = p.server || {};
      lines.push(`| ${p.name} | ${p.users} | ${fixed(p.totalRequests ? p.perSecond : 0, 1)} | ${p.p95} | ${p.p99} | ${fixed(p.totalErrorPercent, 2)} | ${s.cpuAveragePercent ?? '-'} | ${s.memoryMaxMb ?? '-'} | ${s.loopDelayP99MaxMs ?? '-'} | ${s.poolWaitingMax ?? '-'} |`);
    }
    lines.push('');
  };
  phaseTable(result.test === 'stress' ? 'Steps' : 'Phases', result.phases);
  phaseTable('Minute by minute', result.timeline);

  if (result.timeline.length > 1) {
    lines.push('## Unpaginated lists over time', '', '| Window | List faults p95 ms / KB | List maintenance p95 ms / KB | List own bookings p95 ms / KB |', '|---|---|---|---|');
    for (const row of result.timeline) lines.push(`| ${row.name} | ${row.lists.map((l) => `${l.p95} / ${fixed(l.averageKb)}`).join(' | ')} |`);
    lines.push('');
  }

  lines.push('## By request', '', '| Request | Count | Errors % | Average ms | Median ms | p95 ms | p99 ms | Max ms | Average KB |', '|---|---|---|---|---|---|---|---|---|');
  for (const r of result.byLabel) {
    lines.push(`| ${r.label} | ${r.requests} | ${fixed(r.errorPercent, 2)} | ${fixed(r.average)} | ${r.median} | ${r.p95} | ${r.p99} | ${r.max} | ${fixed(r.averageKb, 1)} |`);
  }
  lines.push('');
  if (result.failures.length) {
    lines.push('## Failed requests', '', '| Request and response | Count |', '|---|---|');
    for (const f of result.failures.slice(0, 20)) lines.push(`| ${f.what} | ${f.count} |`);
    lines.push('');
  }
  const errors = Object.entries(result.serverErrors);
  if (errors.length) {
    lines.push('## Server errors (5xx) in the log', '', '| Message | Count |', '|---|---|');
    for (const [message, count] of errors) lines.push(`| ${message} | ${count} |`);
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { analyse, toMarkdown };
