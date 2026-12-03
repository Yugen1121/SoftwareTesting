jest.mock("../../src/repositories/booking.repository", () => ({
    create: jest.fn(),
    findById: jest.fn(),
    list: jest.fn(),
    update: jest.fn()
}));

jest.mock("../../src/repositories/equipment.repository", () => ({
    findById: jest.fn(),
    updateStatus: jest.fn()
}));

jest.mock("../../src/database/connection", () => ({
    withTransaction: jest.fn()
}));

const bookingRepo = require("../../src/repositories/booking.repository");
const equipmentRepo = require("../../src/repositories/equipment.repository");
const db = require("../../src/database/connection");
const bookingService = require("../../src/services/booking.service");

const hoursFromNow = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
const user = { id: 1, role: "user" };
let client;
let booking;

beforeEach(() => {
    jest.clearAllMocks();
    client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    db.withTransaction.mockImplementation((work) => work(client));
    booking = { id: 100, equipment_id: 10, user_id: 1, status: "confirmed", start_at: hoursFromNow(24), end_at: hoursFromNow(26) };
});
