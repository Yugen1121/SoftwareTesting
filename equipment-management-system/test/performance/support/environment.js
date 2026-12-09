const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const bcrypt = require('bcrypt');
const { Pool } = require('pg');
const { PostgreSqlContainer } = require('@testcontainers/postgresql');
const runMigrations = require('../../integration/run-migrations');

const PORT = Number(process.env.PERF_PORT || 3100);
const PASSWORD = 'Perf!Passw0rd1';
const BCRYPT_ROUNDS = 12;
const projectRoot = path.resolve(__dirname, '../../..');
const usersFile = path.join(__dirname, '../data/users.csv');

const assertPortFree = (port) => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', () => reject(new Error(`Port ${port} is already in use. Stop whatever is using it, or set PERF_PORT.`)));
  probe.once('listening', () => probe.close(resolve));
  probe.listen(port);
});

const testUsers = () => fs.readFileSync(usersFile, 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.split(',')[0]);

async function seed(pool) {
  await pool.query(
    `TRUNCATE equipment_status_history, maintenance, faults, bookings, equipment, users
     RESTART IDENTITY CASCADE`
  );
  await pool.query("INSERT INTO roles(name) VALUES ('manager') ON CONFLICT (name) DO NOTHING");

  const hash = await bcrypt.hash(PASSWORD, BCRYPT_ROUNDS);
  const accounts = [
    ['perf.admin@example.com', 'admin'],
    ['perf.manager@example.com', 'manager'],
    ['perf.tech@example.com', 'technician'],
    ...testUsers().map((email) => [email, 'user'])
  ];
  for (const [email, role] of accounts) {
    await pool.query(
      `INSERT INTO users(full_name, email, password_hash, role_id)
       VALUES($1, $2, $3, (SELECT id FROM roles WHERE name = $4))`,
      [`Performance ${role}`, email, hash, role]
    );
  }

  await pool.query(
    `INSERT INTO equipment(equipment_code, name, description, category, location, status)
     SELECT 'PERF-' || LPAD(n::text, 4, '0'),
            'Item ' || n,
            'Seeded item for performance testing',
            (ARRAY['Computing','Electronics','Workshop','Audio Visual'])[1 + n % 4],
            'Lab ' || (1 + n % 10),
            CASE WHEN n BETWEEN 801 AND 899
                 THEN (ARRAY['booked','under_maintenance','out_of_service'])[1 + n % 3]
                 ELSE 'available' END
     FROM generate_series(1, 1000) AS n`
  );

  await pool.query(
    `INSERT INTO bookings(equipment_id, user_id, start_at, end_at, status, purpose)
     SELECT 1 + n % 1000, 4 + n % 50,
            NOW() - (n || ' days')::interval,
            NOW() - (n || ' days')::interval + INTERVAL '1 hour',
            'completed', 'Past booking'
     FROM generate_series(1, 500) AS n`
  );
  await pool.query(
    `INSERT INTO faults(equipment_id, reported_by, description, severity, status)
     SELECT 1 + n % 1000, 4 + n % 50, 'Seeded fault ' || n,
            (ARRAY['low','medium','high','critical'])[1 + n % 4],
            CASE WHEN n % 10 = 0 THEN 'open' ELSE 'resolved' END
     FROM generate_series(1, 500) AS n`
  );
  await pool.query(
    `INSERT INTO maintenance(equipment_id, technician_id, maintenance_type, description, scheduled_at, completed_at, status)
     SELECT 1 + n % 1000, 3, 'service', 'Seeded service ' || n,
            NOW() - (n || ' days')::interval, NOW() - (n || ' days')::interval, 'completed'
     FROM generate_series(1, 200) AS n`
  );
  await pool.query('ANALYZE');
}

async function waitForHealth(server, port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) break;
    try {
      const response = await fetch(`http://localhost:${port}/health`);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error('The performance server did not start. See server.log in the results folder.');
}

exports.PORT = PORT;

exports.start = async ({ outputDir }) => {
  await assertPortFree(PORT);
  fs.mkdirSync(outputDir, { recursive: true });

  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('equipment_perf')
    .withUsername('perf_user')
    .withPassword('perf_password')
    .start();
  const databaseUrl = container.getConnectionUri();
  const pool = new Pool({ connectionString: databaseUrl });
  let server;

  const stop = async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const exited = new Promise((resolve) => server.once('exit', resolve));
      server.kill();
      await exited;
    }
    await pool.end();
    await container.stop();
  };

  try {
    const log = console.log;
    console.log = () => {};
    try {
      await runMigrations(pool);
    } finally {
      console.log = log;
    }
    await seed(pool);

    const serverLog = fs.openSync(path.join(outputDir, 'server.log'), 'w');
    server = spawn(process.execPath, [path.join(__dirname, 'perf-server.js')], {
      cwd: projectRoot,
      stdio: ['ignore', serverLog, serverLog],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(PORT),
        DATABASE_URL: databaseUrl,
        DB_SSL: 'false',
        JWT_SECRET: 'performance-test-secret-0123456789abcdef',
        JWT_EXPIRES_IN: '2h',
        BCRYPT_ROUNDS: String(BCRYPT_ROUNDS),
        CORS_ORIGIN: '*',
        LOG_LEVEL: 'warn',
        PERF_MONITOR_FILE: path.join(outputDir, 'server-monitor.csv')
      }
    });
    await waitForHealth(server, PORT);
  } catch (error) {
    await stop();
    throw error;
  }

  return { pool, stop, url: `http://localhost:${PORT}` };
};
