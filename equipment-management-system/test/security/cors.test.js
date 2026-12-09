const request = require('supertest');
const { isolatedApp } = require('./helpers');

require('../../src/config/logger').silent = true;

const ALLOWED = 'https://allowed.example';
const OTHER = 'https://evil.example';

describe('CORS', () => {
  describe('with CORS_ORIGIN set to one site', () => {
    const app = isolatedApp({ CORS_ORIGIN: ALLOWED });

    it('allows the configured origin', async () => {
      const res = await request(app).get('/health').set('Origin', ALLOWED);

      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
    });

    it('does not allow any other origin', async () => {
      const res = await request(app).get('/health').set('Origin', OTHER);

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('does not answer a preflight request from another origin with allow headers', async () => {
      const res = await request(app)
        .options('/api/equipment')
        .set('Origin', OTHER)
        .set('Access-Control-Request-Method', 'POST');

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('answers a preflight request from the configured origin', async () => {
      const res = await request(app)
        .options('/api/equipment')
        .set('Origin', ALLOWED)
        .set('Access-Control-Request-Method', 'POST');

      expect(res.status).toBeLessThan(300);
      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED);
    });
  });

  describe('with CORS_ORIGIN set to a list', () => {
    const app = isolatedApp({ CORS_ORIGIN: `${ALLOWED}, https://second.example` });

    it('allows each listed origin and nothing else', async () => {
      const first = await request(app).get('/health').set('Origin', ALLOWED);
      const second = await request(app).get('/health').set('Origin', 'https://second.example');
      const other = await request(app).get('/health').set('Origin', OTHER);

      expect(first.headers['access-control-allow-origin']).toBe(ALLOWED);
      expect(second.headers['access-control-allow-origin']).toBe('https://second.example');
      expect(other.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('with the default setting', () => {
    const app = isolatedApp({ CORS_ORIGIN: '*' });

    it('lets any website call the API', async () => {
      const res = await request(app).get('/health').set('Origin', OTHER);

      expect(res.headers['access-control-allow-origin']).toBe(OTHER);
    });
  });
});
