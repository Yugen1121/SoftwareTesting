const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createUser } = require('../integration/helpers/db');

exports.makeUser = async (role, fullName) => {
  const user = await createUser({ role, fullName });
  const token = jwt.sign({ sub: String(user.id), role }, process.env.JWT_SECRET, { expiresIn: '1h' });
  return { ...user, role, token };
};

exports.call = (app, method, path, user, body) => {
  let req = request(app)[method](path);
  if (user) req = req.set('Authorization', `Bearer ${user.token}`);
  return body === undefined ? req : req.send(body);
};

exports.isolatedApp = (env = {}) => {
  const saved = {};
  for (const key of Object.keys(env)) {
    saved[key] = process.env[key];
    process.env[key] = env[key];
  }
  let app;
  try {
    jest.isolateModules(() => {
      app = require('../../src/app');
    });
  } finally {
    for (const key of Object.keys(env)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
  return app;
};

exports.PASSWORD = 'StrongP@ss1';
