require('../../../src/server');

process.on('message', (message) => {
  if (message === 'shutdown') process.emit('SIGTERM', 'SIGTERM');
});
