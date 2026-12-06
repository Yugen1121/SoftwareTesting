const path = require('path');
const environment = require('./support/environment');

async function main() {
  const outputDir = path.resolve(__dirname, '../../coverage/performance/serve');
  console.log('Preparing a temporary database and server...');
  const system = await environment.start({ outputDir });
  console.log(`\nReady at ${system.url}`);
  console.log('Open a plan from test/performance/plans in the JMeter window and press Start.');
  console.log('Press Ctrl+C here when you have finished. The database is then removed.');

  const keepAlive = setInterval(() => {}, 60000);
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(keepAlive);
    console.log('\nStopping...');
    await system.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
