

jest.mock("../../src/repositories/equipment.repository", () => ({
    findById: jest.fn()
}));

jest.mock("../../src/repositories/fault.repository", () => ({
    create: jest.fn(),
    findById: jest.fn(),
    list: jest.fn(),
    update: jest.fn()
}));

jest.mock("../../src/repositories/user.repository", () => ({
    findById: jest.fn()
}));

const equipmentRepo = require("../../src/repositories/equipment.repository");
const faultRepo = require("../../src/repositories/fault.repository");
const userRepo = require("../../src/repositories/user.repository");
const faultService = require("../../src/services/fault.service.js")

describe("Fault creation services unit test on", ()=>{
    beforeEach(()=>{
            jest.clearAllMocks();

    })

    it("checks if the report for an non-existant equipment gets rejected", async () => {
        equipmentRepo.findById.mockResolvedValue(null)
        await expect(faultService.create({ equipmentId: 1 }, { id: 1 }))
         .rejects.toMatchObject({ statusCode: 404 });


    })

    it("check weather it returns valid out put for valid input", async () => {
        const eq1 = {
            equipmentCode: 1,
            name: "gun",
            description: "It's a gun.",
            category: "Firearm",
            location: "lab 1",
            status: "available"
            }
        equipmentRepo.findById.mockResolvedValue(async () => {
            return eq1
        })
        
        faultRepo.create.mockResolvedValue({
            ...eq1, reportedBy: 1
        })

        const fault = await faultService.create(eq1, {id: 1})
        expect(fault).toBeDefined()
        console.log(fault)
        expect(fault).toMatchObject({
            ...eq1, reportedBy: 1
        })
    })
})

describe("Fault update test", ()=>{
    beforeEach(() => {
        jest.clearAllMocks()
    })

    it("Checks weather it rejects fault reports that are non-existent", async () => {
        equipmentRepo.findById.mockResolvedValue(null)
        await expect(faultService.create({ equipmentId: 1 }, { id: 1 }))
         .rejects.toMatchObject({ statusCode: 404 });
    })

    it("Checks weather it return the correct uptaed fault report", async () => {
        
        const existingFault = { id: 1, severity: "medium" };
        const updateData = {
                severity: "high"
            };

        const updatedFault = {
                ...existingFault,
                ...updateData
            };

        faultRepo.findById.mockResolvedValue(existingFault);
        faultRepo.update.mockResolvedValue(updatedFault);

        const result = await faultService.update(1, updateData);

        expect(faultRepo.findById).toHaveBeenCalledWith(1);

        expect(faultRepo.update).toHaveBeenCalledWith(1, updateData);

        expect(result).toEqual(updatedFault);
    })

    it("rejects assigning a fault to a normal user", async () => {
        faultRepo.findById.mockResolvedValue({ id: 1 });
        userRepo.findById.mockResolvedValue({ id: 5, role: "user" });

        await expect(faultService.update(1, { assignedTo: 5 }))
            .rejects.toMatchObject({ statusCode: 400 });

        expect(faultRepo.update).not.toHaveBeenCalled();
    })

    it.each(["technician", "manager", "admin"])("allows assigning a fault to a %s", async (role) => {
        faultRepo.findById.mockResolvedValue({ id: 1 });
        userRepo.findById.mockResolvedValue({ id: 5, role });
        faultRepo.update.mockResolvedValue({ id: 1, assigned_to: 5 });

        const result = await faultService.update(1, { assignedTo: 5 });

        expect(result).toEqual({ id: 1, assigned_to: 5 });
        expect(faultRepo.update).toHaveBeenCalledWith(1, { assignedTo: 5 });
    })

    it("leaves an unknown assignee for the database to reject", async () => {
        faultRepo.findById.mockResolvedValue({ id: 1 });
        userRepo.findById.mockResolvedValue(null);
        faultRepo.update.mockResolvedValue({ id: 1 });

        await faultService.update(1, { assignedTo: 999999 });

        expect(faultRepo.update).toHaveBeenCalledWith(1, { assignedTo: 999999 });
    })

    it("allows clearing the assignee without looking anyone up", async () => {
        faultRepo.findById.mockResolvedValue({ id: 1 });
        faultRepo.update.mockResolvedValue({ id: 1, assigned_to: null });

        await faultService.update(1, { assignedTo: null });

        expect(userRepo.findById).not.toHaveBeenCalled();
    })

})