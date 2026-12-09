const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const environment = require('./support/environment');
const { analyse, toMarkdown } = require('./support/results');

const ORDER = ['smoke', 'booking-race', 'load', 'spike', 'stress'];
const resultsRoot = path.resolve(__dirname, '../../coverage/performance');

function findJMeter() {
  const home = process.env.JMETER_HOME || 'C:/apache-jmeter-5.6.3';
  const jar = path.join(home, 'bin', 'ApacheJMeter.jar');
  if (!fs.existsSync(jar)) throw new Error(`JMeter not found in "${home}". Set JMETER_HOME to your JMeter folder.`);
  return jar;
}

function runJMeter(jar, test, outputDir, extra) {
  const output = fs.openSync(path.join(outputDir, 'jmeter-console.log'), 'w');
  const args = [
    '-Xms1g', '-Xmx2g', '-jar', jar, '-n',
    '-t', path.join(__dirname, 'plans', `${test}.jmx`),
    '-l', path.join(outputDir, 'results.jtl'),
    '-j', path.join(outputDir, 'jmeter.log'),
    '-e', '-o', path.join(outputDir, 'dashboard'),
    `-Jport=${environment.PORT}`,
    ...extra
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('java', args, { cwd: outputDir, stdio: ['ignore', output, output] });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`JMeter exited with code ${code}. See jmeter-console.log in ${outputDir}`))));
  });
}

async function runTest(jar, test, extra) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outputDir = path.join(resultsRoot, `${test}_${stamp}`);
  console.log(`\n=== ${test}: preparing a fresh database and server`);
  const system = await environment.start({ outputDir });
  try {
    console.log('Running JMeter...');
    await runJMeter(jar, test, outputDir, extra);
    const property = (name, fallback) => {
      const match = extra.find((arg) => arg.startsWith(`-J${name}=`));
      return match ? Number(match.split('=')[1]) : fallback;
    };
    const { rows } = await system.pool.query(
      "SELECT COUNT(*)::int AS total FROM bookings WHERE equipment_id = $1 AND status = 'confirmed'",
      [property('raceEquipment', 900)]
    );
    const result = analyse(test, {
      jtl: path.join(outputDir, 'results.jtl'),
      monitorFile: path.join(outputDir, 'server-monitor.csv'),
      serverLog: path.join(outputDir, 'server.log'),
      confirmedBookings: rows[0].total,
      settings: {
        users: property('users', 50),
        phaseSeconds: property('phaseSeconds', 60),
        stepSeconds: property('stepSeconds', 120)
      }
    });
    fs.writeFileSync(path.join(outputDir, 'summary.json'), JSON.stringify(result, null, 2));
    fs.writeFileSync(path.join(outputDir, 'summary.md'), toMarkdown(result));

    const { overall } = result;
    console.log(`${overall.requests} requests, ${overall.perSecond.toFixed(1)}/s, ${overall.errorPercent.toFixed(2)}% failed, p95 ${result.exceptPasswordRequests.p95} ms (except sign-in)`);
    for (const check of result.checks) console.log(`  ${check.passed ? 'PASS' : 'FAIL'}  ${check.rule}: ${check.actual}`);
    if (result.breakingPoint) console.log(`  Breaking point: ${result.breakingPoint}`);
    console.log(`  Summary:   ${path.join(outputDir, 'summary.md')}`);
    console.log(`  Dashboard: ${path.join(outputDir, 'dashboard', 'index.html')}`);
    return result.checks.every((check) => check.passed);
  } finally {
    await system.stop();
  }
}

async function main() {
  const [name = 'all', ...extra] = process.argv.slice(2);
  const tests = name === 'all' ? ORDER : [name];
  if (!tests.every((test) => ORDER.includes(test))) throw new Error(`Unknown test "${name}". Choose: all, ${ORDER.join(', ')}`);
  const jar = findJMeter();
  const failed = [];
  for (const test of tests) {
    if (!(await runTest(jar, test, extra))) failed.push(test);
  }
  console.log(failed.length ? `\nPass rules not met in: ${failed.join(', ')}` : '\nAll pass rules met.');
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
