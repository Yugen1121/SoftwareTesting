jest.mock("../../src/repositories/booking.repository", () => ({
    create: jest.fn(),
    findById: jest.fn(),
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

describe("Booking update service unit tests", () => {
    beforeEach(() => {
        bookingRepo.findById.mockResolvedValue(booking);
        bookingRepo.update.mockResolvedValue({ ...booking, purpose: "Updated" });
    });

    it("should update the booking", async () => {
        const result = await bookingService.update(100, { purpose: "Updated" }, user);

        expect(result.purpose).toBe("Updated");
        expect(bookingRepo.update).toHaveBeenCalledWith(100, { purpose: "Updated" }, client);
    });

    it("should reject a booking that does not exist", async () => {
        bookingRepo.findById.mockResolvedValue(null);

        await expect(bookingService.update(100, {}, user)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("should reject a user updating someone else's booking", async () => {
        await expect(bookingService.update(100, {}, { id: 2, role: "user" })).rejects.toMatchObject({ statusCode: 403 });
    });

    it("should reject a booking that is not confirmed", async () => {
        bookingRepo.findById.mockResolvedValue({ ...booking, status: "cancelled" });

        await expect(bookingService.update(100, {}, user)).rejects.toMatchObject({ statusCode: 409 });
    });

    it("should reject an end time before the start time", async () => {
        await expect(bookingService.update(100, { endAt: hoursFromNow(23) }, user))
            .rejects.toThrow("Booking end must be after start.");
    });

    it("should reject an update that conflicts with another booking", async () => {
        client.query.mockResolvedValue({ rows: [{ id: 99 }] });

        await expect(bookingService.update(100, { endAt: hoursFromNow(30) }, user))
            .rejects.toThrow("Updated booking conflicts with another reservation.");
        expect(bookingRepo.update).not.toHaveBeenCalled();
    });
});

describe("Booking cancel service unit tests", () => {
    beforeEach(() => {
        bookingRepo.findById.mockResolvedValue(booking);
        bookingRepo.update.mockResolvedValue({ ...booking, status: "cancelled" });
    });

    it("should cancel a future booking without touching the equipment", async () => {
        const result = await bookingService.cancel(100, user);

        expect(result.status).toBe("cancelled");
        expect(bookingRepo.update).toHaveBeenCalledWith(100, { status: "cancelled" });
        expect(db.withTransaction).not.toHaveBeenCalled();
    });

    it("should free the equipment when an active booking is cancelled", async () => {
        bookingRepo.findById.mockResolvedValue({ ...booking, start_at: hoursFromNow(-1), end_at: hoursFromNow(1) });
        equipmentRepo.findById.mockResolvedValue({ id: 10, status: "booked" });

        await bookingService.cancel(100, user);

        expect(equipmentRepo.updateStatus).toHaveBeenCalledWith(10, "available", client);
        expect(client.query).toHaveBeenCalledWith(expect.stringContaining("equipment_status_history"), [10, 1]);
    });

    it("should reject a booking that does not exist", async () => {
        bookingRepo.findById.mockResolvedValue(null);

        await expect(bookingService.cancel(100, user)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("should reject a user cancelling someone else's booking", async () => {
        await expect(bookingService.cancel(100, { id: 2, role: "user" })).rejects.toMatchObject({ statusCode: 403 });
    });

    it("should reject a booking that is already cancelled", async () => {
        bookingRepo.findById.mockResolvedValue({ ...booking, status: "cancelled" });

        await expect(bookingService.cancel(100, user)).rejects.toMatchObject({ statusCode: 409 });
        expect(bookingRepo.update).not.toHaveBeenCalled();
    });
});
