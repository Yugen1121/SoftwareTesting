const { BeforeAll, Before, AfterAll, setDefaultTimeout } = require('@cucumber/cucumber');
const system = require('./system');

setDefaultTimeout(30000);

BeforeAll({ timeout: 180000 }, async () => {
  await system.start();
});

Before(async function () {
  await system.helpers().resetDatabase();
  this.app = system.freshApp();
});

AfterAll({ timeout: 60000 }, async () => {
  await system.stop();
});
