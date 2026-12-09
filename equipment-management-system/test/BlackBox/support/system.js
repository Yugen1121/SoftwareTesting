const { PostgreSqlContainer } = require('@testcontainers/postgresql');
const { Pool } = require('pg');
const runMigrations = require('../../integration/run-migrations');

const state = { container: null, url: null, migratedRoles: [] };

const guard = () => {
  if (!state.url || require('../../../src/config/config').databaseUrl !== state.url) {
    throw new Error('Refusing to use a database that is not the BDD test container.');
  }
};

exports.start = async () => {
  state.container = await new PostgreSqlContainer(process.env.TEST_POSTGRES_IMAGE || 'postgres:17-alpine')
    .withDatabase('bdd_test')
    .withUsername('test_user')
    .withPassword('test_password')
    .start();
  state.url = state.container.getConnectionUri();

  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = state.url;
  process.env.JWT_SECRET = 'bdd-test-secret-0123456789-0123456789';
  process.env.BCRYPT_ROUNDS = '4';
  process.env.DB_SSL = 'false';

  const pool = new Pool({ connectionString: state.url });
  try {
    await runMigrations(pool);
    const { rows } = await pool.query('SELECT name FROM roles ORDER BY name');
    state.migratedRoles = rows.map((row) => row.name);
    await pool.query("INSERT INTO roles(name) VALUES ('manager') ON CONFLICT (name) DO NOTHING");
  } finally {
    await pool.end();
  }

  require('../../../src/config/logger').silent = true;
};

exports.db = () => {
  guard();
  return require('../../../src/database/connection');
};

exports.helpers = () => {
  guard();
  return require('../../integration/helpers/db');
};

exports.freshApp = () => {
  guard();
  delete require.cache[require.resolve('../../../src/app')];
  return require('../../../src/app');
};

exports.migratedRoles = () => state.migratedRoles;

exports.stop = async () => {
  if (!state.container) return;
  await require('../../../src/database/connection').pool.end();
  await state.container.stop();
};
