const http = require('http');
const { start, sleep } = require('./support/stack');

jest.setTimeout(120000);

describe('Reliability: shutting the server down', () => {
  let stack;
  const started = [];

  const launch = async () => {
    const server = await stack.spawnServer();
    started.push(server);
    return server;
  };

  const exitWithin = (server, ms) => Promise.race([
    server.exited,
    sleep(ms).then(() => 'timeout')
  ]);

  beforeAll(async () => {
    stack = await start();
  });

  afterAll(async () => {
    await stack.stop(started);
  });

  afterEach(() => {
    stack.proxy.setDelay(0);
  });

  it('exits with code 0 soon after being told to stop while idle', async () => {
    const server = await launch();

    server.terminate();
    const result = await exitWithin(server, 5000);

    expect(result).toEqual({ code: 0, signal: null });
  });

  it('finishes a request that is already running before it exits', async () => {
    const server = await launch();
    stack.proxy.setDelay(300);

    const pending = fetch(`${server.base}/api/equipment`, {
      headers: { Authorization: `Bearer ${stack.token}` },
      signal: AbortSignal.timeout(20000)
    });
    await sleep(500);
    server.terminate();
    const res = await pending;
    const body = await res.json();
    const result = await exitWithin(server, 10000);

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(result).toEqual({ code: 0, signal: null });
  });

  it('exits even when a client keeps an idle connection open', async () => {
    const server = await launch();
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    await new Promise((resolve, reject) => {
      http.get(`${server.base}/health`, { agent }, (res) => {
        res.resume();
        res.on('end', resolve);
      }).on('error', reject);
    });

    server.terminate();
    const result = await exitWithin(server, 8000);
    agent.destroy();

    expect(result).toEqual({ code: 0, signal: null });
  });

  it('stops accepting new connections once it has been told to stop', async () => {
    const server = await launch();
    stack.proxy.setDelay(300);

    const pending = fetch(`${server.base}/api/equipment`, {
      headers: { Authorization: `Bearer ${stack.token}` },
      signal: AbortSignal.timeout(20000)
    });
    await sleep(500);
    server.terminate();
    await sleep(300);
    const late = await fetch(`${server.base}/health`, { signal: AbortSignal.timeout(5000) }).then(
      (res) => res.status,
      () => 'refused'
    );
    await pending;
    await exitWithin(server, 10000);

    expect(late).toBe('refused');
  });
});
