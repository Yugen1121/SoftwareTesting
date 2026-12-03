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

describe("Booking creation service unit tests", () => {
    const data = { equipmentId: 10, startAt: hoursFromNow(24), endAt: hoursFromNow(26) };

    beforeEach(() => {
        equipmentRepo.findById.mockResolvedValue({ id: 10, status: "available" });
        bookingRepo.create.mockResolvedValue(booking);
    });

    it("should create a booking for the logged in user", async () => {
        const result = await bookingService.create(data, user);

        expect(result).toEqual(booking);
        expect(bookingRepo.create).toHaveBeenCalledWith({ ...data, userId: 1 }, client);
        expect(equipmentRepo.updateStatus).not.toHaveBeenCalled();
    });

    it("should mark the equipment as booked when the booking has already started", async () => {
        await bookingService.create({ ...data, startAt: hoursFromNow(-1) }, user);

        expect(equipmentRepo.updateStatus).toHaveBeenCalledWith(10, "booked", client);
    });

    it("should reject equipment that does not exist", async () => {
        equipmentRepo.findById.mockResolvedValue(null);

        await expect(bookingService.create(data, user)).rejects.toMatchObject({ statusCode: 404 });
        expect(bookingRepo.create).not.toHaveBeenCalled();
    });

    it("should reject equipment that is not available", async () => {
        equipmentRepo.findById.mockResolvedValue({ id: 10, status: "under_maintenance" });

        await expect(bookingService.create(data, user)).rejects.toMatchObject({ statusCode: 409 });
        expect(bookingRepo.create).not.toHaveBeenCalled();
    });

    it("should reject a booking that overlaps another booking", async () => {
        client.query.mockResolvedValue({ rows: [{ id: 99 }] });

        await expect(bookingService.create(data, user))
            .rejects.toThrow("Equipment is already booked during that period.");
        expect(bookingRepo.create).not.toHaveBeenCalled();
    });
});
