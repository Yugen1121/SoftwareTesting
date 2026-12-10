const { start, sleep } = require('./support/stack');

jest.setTimeout(120000);

describe('Reliability: the API when its database goes away', () => {
  let stack;
  let server;

  const get = async (path, { token = stack.token, timeoutMs = 20000 } = {}) => {
    const started = Date.now();
    const res = await fetch(`${server.base}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { status: res.status, body, text, elapsed: Date.now() - started };
  };

  const waitFor200 = async (path, seconds) => {
    const until = Date.now() + seconds * 1000;
    let last;
    while (Date.now() < until) {
      try {
        last = await get(path, { timeoutMs: 8000 });
        if (last.status === 200) return last;
      } catch {
        last = undefined;
      }
      await sleep(500);
    }
    return last;
  };

  beforeAll(async () => {
    stack = await start();
    server = await stack.spawnServer();
  });

  afterAll(async () => {
    await stack.stop([server]);
  });

  afterEach(async () => {
    stack.proxy.setDelay(0);
    await stack.proxy.resume();
    await waitFor200('/api/equipment', 20);
  });

  it('serves a normal request before anything goes wrong', async () => {
    const res = await get('/api/equipment');

    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((row) => row.equipment_code)).toContain('REL-001');
  });

  describe('when the database refuses connections', () => {
    it('answers with a JSON error quickly and stays up', async () => {
      await stack.proxy.stop();

      const res = await get('/api/equipment');

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.stack).toBeUndefined();
      expect(res.elapsed).toBeLessThan(6000);
      expect(server.isRunning()).toBe(true);
    });

    it('keeps answering requests that do not need the database', async () => {
      await stack.proxy.stop();

      const health = await get('/health', { token: null });
      const unknown = await get('/api/missing');

      expect(health.status).toBe(200);
      expect(unknown.status).toBe(404);
    });

    it.failing('does not show the database address in the error message', async () => {
      await stack.proxy.stop();

      const res = await get('/api/equipment');

      expect(res.text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1|localhost|:\d{4,5}/);
    });

    it.failing('reports the problem on the health endpoint', async () => {
      await stack.proxy.stop();

      const res = await get('/health', { token: null });

      expect(res.status).not.toBe(200);
    });

    it('recovers by itself when the database comes back', async () => {
      await stack.proxy.stop();
      await get('/api/equipment');

      await stack.proxy.resume();
      const res = await get('/api/equipment');

      expect(res.status).toBe(200);
      expect(server.isRunning()).toBe(true);
    });
  });

  describe('when the database accepts connections but never answers', () => {
    // Going silent also drops the open connections. Without the pause, a request
    // can reach the API before its pool has noticed, and fail at once on a dead
    // connection instead of waiting for the connection timeout.
    const goSilent = async () => {
      stack.proxy.setBlackhole(true);
      await sleep(300);
    };

    it('gives up after the connection timeout instead of hanging', async () => {
      await goSilent();

      const res = await get('/api/equipment', { timeoutMs: 15000 });

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.elapsed).toBeGreaterThanOrEqual(4000);
      expect(res.elapsed).toBeLessThan(9000);
      expect(server.isRunning()).toBe(true);
    });

    it('recovers when the database starts answering again', async () => {
      await goSilent();
      await get('/api/equipment', { timeoutMs: 15000 });

      stack.proxy.setBlackhole(false);
      const res = await waitFor200('/api/equipment', 15);

      expect(res.status).toBe(200);
    });
  });

  describe('when connections are cut in the middle of a request', () => {
    it('ends the request with an error, does not crash, and works again afterwards', async () => {
      await get('/api/equipment');
      stack.proxy.setDelay(400);

      const pending = get('/api/equipment');
      await sleep(300);
      stack.proxy.cutConnections();
      const res = await pending;

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(server.isRunning()).toBe(true);

      stack.proxy.setDelay(0);
      const after = await waitFor200('/api/equipment', 15);
      expect(after.status).toBe(200);
    });

    it('recovers when only the idle connections in the pool are cut', async () => {
      await Promise.all([get('/api/equipment'), get('/api/equipment'), get('/api/equipment')]);

      stack.proxy.cutConnections();
      await sleep(300);
      const res = await get('/api/equipment');

      expect(res.status).toBe(200);
      expect(server.isRunning()).toBe(true);
    });
  });

  describe('when the database server itself restarts', () => {
    it('serves requests again without restarting the API', async () => {
      await stack.container.restart();

      const res = await waitFor200('/api/equipment', 40);

      expect(res.status).toBe(200);
      expect(res.body.data.rows.map((row) => row.equipment_code)).toContain('REL-001');
      expect(server.isRunning()).toBe(true);
    });
  });
});
