const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');
const runMigrations = require('../../integration/run-migrations');
const createDbProxy = require('./db-proxy');

const projectRoot = path.resolve(__dirname, '../../..');
const JWT_SECRET = 'reliability-test-secret-0123456789abcdef';

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

exports.sleep = sleep;

exports.start = async () => {
  const container = await new PostgreSqlContainer(process.env.TEST_POSTGRES_IMAGE || 'postgres:16-alpine')
    .withDatabase('equipment_reliability')
    .withUsername('rel_user')
    .withPassword('rel_password')
    .start();

  const setup = new Pool({ connectionString: container.getConnectionUri() });
  await runMigrations(setup);
  await setup.query(
    `INSERT INTO users(full_name, email, password_hash, role_id)
     VALUES('Reliability Admin', 'rel.admin@example.com', 'x', (SELECT id FROM roles WHERE name = 'admin'))`
  );
  await setup.query(
    `INSERT INTO equipment(equipment_code, name, location) VALUES('REL-001', 'Reliability Laptop', 'Lab 1')`
  );
  await setup.end();

  const proxy = createDbProxy(() => ({ host: container.getHost(), port: container.getPort() }));
  await proxy.start();

  const token = jwt.sign({ sub: '1', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
  const baseOf = (port) => `http://127.0.0.1:${port}`;

  const spawnServer = async () => {
    const port = await freePort();
    const realSignals = process.platform !== 'win32';
    const entry = realSignals ? 'src/server.js' : path.join(__dirname, 'run-server.js');
    const child = spawn(process.execPath, [entry], {
      cwd: projectRoot,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: 'test',
        PORT: String(port),
        DATABASE_URL: `postgresql://rel_user:rel_password@127.0.0.1:${proxy.port}/equipment_reliability`,
        DB_SSL: 'false',
        JWT_SECRET,
        BCRYPT_ROUNDS: '4',
        CORS_ORIGIN: '*'
      },
      stdio: realSignals ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe', 'ipc']
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));

    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`Server exited early: ${output}`);
      try {
        const res = await fetch(`${baseOf(port)}/health`);
        if (res.ok) break;
      } catch {
        await sleep(200);
      }
    }

    return {
      child,
      port,
      base: baseOf(port),
      exited,
      output: () => output,
      isRunning: () => child.exitCode === null && child.signalCode === null,
      terminate: () => {
        if (realSignals) child.kill('SIGTERM');
        else child.send('shutdown');
      }
    };
  };

  const stop = async (servers) => {
    for (const server of servers) {
      if (server.isRunning()) {
        server.child.kill('SIGKILL');
        await server.exited;
      }
    }
    await proxy.stop();
    await container.stop();
  };

  return { container, proxy, token, spawnServer, stop };
};
