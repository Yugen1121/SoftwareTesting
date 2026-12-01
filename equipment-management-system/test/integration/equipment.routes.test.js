const db = require("../../src/database/connection");
const app = require("../../src/app");
const jwt = require('jsonwebtoken');
const config = require('../../src/config/config');
const request = require('supertest');
const { resetDatabase, createUser, createEquipment } = require('./helpers/db');
const equipmentData = require("./helpers/models/equipments");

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
        equipment = await createEquipment();
        token = createToken(user.id);
    });

    afterAll(async () => {
        await resetDatabase();
        await db.pool.end();
    });

    it('Should reject a request without a valid JWT token', async ()=> {
        const response = await request(app)
        .get('/api/equipment');
        expect(response.status).toBe(401);
        expect(response.body).toBeDefined();
    });

    it('Should return a list of equipment', async ()=> {
        const response = await request(app)
        .get('/api/equipment')
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should return equipment in order of availability', async()=> {
        const response = await request(app)
        .get('/api/equipment/availability')
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should return an equipment specified by ID', async ()=> {
        const response = await request(app)
        .get(`/api/equipment/${equipment.id}`)
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should reject a role-limited request if the user does not have the required role', async ()=> {
        equipment2 = await createEquipment({ name: 'Test Equipment Creation' });
        const response = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${token}`)
        .send(equipment2);
        expect(response.status).toBe(403);
        expect(response.body).toBeDefined();
    });

    it('Should allow a user with the required role to create equipment', async ()=> {
        user2 = await createUser({ role: 'admin' });
        token2 = createToken(user2.id);
        equipment2 = equipmentData.equipment2;
        const response = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${token2}`)
        .send(equipment2);
        expect(response.status).toBe(201);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should allow a user with the required role to update equipment', async ()=> {
        user2 = await createUser({ role: 'admin' });
        token2 = createToken(user2.id);
        update = {
            name: 'Test Equipment Update',
        };
        const response = await request(app)
        .put(`/api/equipment/${equipment.id}`)
        .set('Authorization', `Bearer ${token2}`)
        .send(update);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data.name).toBe('Test Equipment Update');
    });

    it('Should allow a user with the required role to update equipment status', async ()=> {
        user2 = await createUser({ role: 'technician' });
        token2 = createToken(user2.id);
        update = {
            status: 'under_maintenance',
        };
        const response = await request(app)
        .patch(`/api/equipment/${equipment.id}/status`)
        .set('Authorization', `Bearer ${token2}`)
        .send(update);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data.status).toBe('under_maintenance');
    });

    it('Should allow a user with the required role to delete equipment', async ()=> {
        user2 = await createUser({ role: 'admin' });
        token2 = createToken(user2.id);
        const response = await request(app)
        .delete(`/api/equipment/${equipment.id}`)
        .set('Authorization', `Bearer ${token2}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
    });

});