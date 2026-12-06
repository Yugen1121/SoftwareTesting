const db = require("../../src/database/connection");
const app = require("../../src/app");
const jwt = require('jsonwebtoken');
const config = require('../../src/config/config');
const request = require('supertest');
const { resetDatabase, createUser, createEquipment } = require('./helpers/db');

describe('Booking Routes Integration Tests', () => {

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
        user2 = await createUser();
        equipment = await createEquipment();
        equipment2 = await createEquipment({ status: 'under_maintenance' });
        token = createToken(user.id);
        token2 = createToken(user2.id);
        booking = {
            equipmentId: equipment.id,
            startAt: '2026-11-20T10:00:00Z',
            endAt: '2026-11-20T12:00:00Z',
            purpose: 'Integration testing'
        };
    });
    
    afterAll(async () => {
        await resetDatabase();
        await db.pool.end();
    });

    it('Should reject a request without a valid JWT token', async ()=> {
        const response = await request(app)
        .get('/api/bookings');
        expect(response.status).toBe(401);
        expect(response.body).toBeDefined();
    });

    it('Should return a list of booking data', async ()=> {
        const response = await request(app)
        .get('/api/bookings')
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should create a new booking', async ()=> {
        const response = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        expect(response.status).toBe(201);
        expect(response.body).toBeDefined();
        expect(response.body.data).toBeDefined();
    });

    it('Should update equipment availability during booking time', async ()=> {
        booking = {
            equipmentId: equipment.id,
            startAt: '2026-11-20T10:00:00Z',
            endAt: '2027-11-20T12:00:00Z',
            purpose: 'Integration testing'
        };
        await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        const equipmentResponse = await request(app)
        .get(`/api/equipment/${equipment.id}`)
        .set('Authorization', `Bearer ${token}`);
        expect(equipmentResponse.body.data.status).toBe('booked');
    });

    it('Should reject a booking for unavailable equipment', async ()=> {
        booking = {
            equipmentId: equipment2.id,
            startAt: '2026-11-20T10:00:00Z',
            endAt: '2026-11-20T12:00:00Z',
            purpose: 'Integration testing'
        };
        const response = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        expect(response.status).toBe(409);
        expect(response.body).toBeDefined();
    });

    it('Should update a booking by ID', async ()=> {
        const bookingResponse = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        const bookingId = bookingResponse.body.data.id;
        update = {
            startAt: '2026-12-20T10:00:00Z',
            endAt: '2026-12-20T12:00:00Z',
            purpose: 'Update test'
        }
        const response = await request(app)
        .put(`/api/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${token}`)
        .send(update);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
        expect(response.body.data).toMatchObject({
            start_at: '2026-12-20T10:00:00.000Z',
            end_at: '2026-12-20T12:00:00.000Z',
            purpose: 'Update test'
        });
    });

    it('Should reject a booking update with start date after end date', async ()=> {
        const bookingResponse = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        const bookingId = bookingResponse.body.data.id;
        update = {
            startAt: '2026-12-20T12:00:00Z',
            endAt: '2026-12-20T10:00:00Z',
            purpose: 'Update test'
        }
        const response = await request(app)
        .put(`/api/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${token}`)
        .send(update);
        expect(response.status).toBe(400);
        expect(response.body).toBeDefined();
    });

    it('Should cancel a booking', async ()=> {
        const bookingResponse = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        const bookingId = bookingResponse.body.data.id;
        const response = await request(app)
        .delete(`/api/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${token}`);
        expect(response.status).toBe(200);
        expect(response.body).toBeDefined();
    });

    it('Should update equipment availability after cancelling a booking', async ()=> {
        booking = {
            equipmentId: equipment.id,
            startAt: '2026-11-20T10:00:00Z',
            endAt: '2027-11-20T12:00:00Z',
            purpose: 'Integration testing'
        };
        const bookingResponse = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${token}`)
        .send(booking);
        const bookingId = bookingResponse.body.data.id;
        await request(app)
        .delete(`/api/bookings/${bookingId}`)
        .set('Authorization', `Bearer ${token}`);
        const equipmentResponse = await request(app)
        .get(`/api/equipment/${equipment.id}`)
        .set('Authorization', `Bearer ${token}`);
        expect(equipmentResponse.body.data.status).toBe('available');
    });

});