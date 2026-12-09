const fs = require('fs');
const { monitorEventLoopDelay } = require('perf_hooks');

const limiterPath = require.resolve('express-rate-limit');
const rateLimit = require(limiterPath);
const raisedLimit = (options) => rateLimit({ ...options, limit: Number(process.env.PERF_RATE_LIMIT || 100000000) });
require.cache[limiterPath].exports = Object.assign(raisedLimit, rateLimit);

require('../../../src/server');

const { pool } = require('../../../src/database/connection');

const monitorFile = process.env.PERF_MONITOR_FILE;
if (monitorFile) {
  const INTERVAL = 2000;
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  let previousCpu = process.cpuUsage();
  let previousTime = Date.now();

  fs.writeFileSync(monitorFile, 'timestamp,rssMb,cpuPercent,loopDelayP99Ms,poolTotal,poolIdle,poolWaiting\n');
  setInterval(() => {
    const now = Date.now();
    const cpu = process.cpuUsage(previousCpu);
    const cpuPercent = (cpu.user + cpu.system) / 1000 / (now - previousTime) * 100;
    fs.appendFileSync(monitorFile, [
      now,
      Math.round(process.memoryUsage().rss / 1048576),
      Math.round(cpuPercent),
      Math.round(delay.percentile(99) / 1e6),
      pool.totalCount,
      pool.idleCount,
      pool.waitingCount
    ].join(',') + '\n');
    delay.reset();
    previousCpu = process.cpuUsage();
    previousTime = now;
  }, INTERVAL).unref();
}
