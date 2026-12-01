const db = require("../../src/database/connection");
const app = require("../../src/app");
const jwt = require('jsonwebtoken');
const config = require('../../src/config/config');
const request = require('supertest');
const { resetDatabase, createUser } = require('./helpers/db');

describe('Equipment Route Integration Tests', ()=> {

    const createToken = (userId) => {
        return jwt.sign(
            { sub: userId },
            config.jwtSecret,
            { expiresIn: '1hr'}
        );
    };

    beforeEach(async () => {
        await resetDatabase();
        user = await createUser();
        token = createToken(user.id);
    });

    afterAll(async () => {
        await resetDatabase();
        await db.pool.end();
    });

    it('Should return a list of all equipment', async ()=> {
        const response = await request(app)
        .get('/api/equipment')
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(Array.isArray(response.body)).toBe(true);
    });

})

