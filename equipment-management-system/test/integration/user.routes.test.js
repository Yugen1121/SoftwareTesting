const db = require("../../src/database/connection");
const app = require("../../src/app");
const jwt = require('jsonwebtoken');
const config = require('../../src/config/config');
const request = require('supertest');
const { resetDatabase, createUser } = require('./helpers/db');

describe('User Routes Integration Tests', () => {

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

    it('Should reject a request without a valid JWT token', async ()=> {
        const response = await request(app)
        .get('/api/users');
        expect(response.status).toBe(401);
        expect(response.body).toBeDefined();
    });

    it('Should reject a role-limited request if the user does not have the required role', async ()=> {
        const response = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(403);
        expect(response.body).toBeDefined();
    });

    it('Should allow a user with the required role to receive a list of users', async ()=> {
        user2 = await createUser({ role: 'admin' });
        token2 = createToken(user2.id);
        const response = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${token2}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

});