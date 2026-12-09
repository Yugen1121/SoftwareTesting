
jest.mock('../../src/repositories/equipment.repository', () => ({
    findById: jest.fn()
}));

jest.mock('../../src/repositories/fault.repository', () => ({
    create: jest.fn(),
    findById: jest.fn(),
    list: jest.fn(),
    update: jest.fn()
}));

jest.mock('../../src/repositories/user.repository', () => ({
    findById: jest.fn()
}));

const equipmentRepo = require('../../src/repositories/equipment.repository');
const faultRepo = require('../../src/repositories/fault.repository');
const userRepo = require('../../src/repositories/user.repository');

const faultService = require('../../src/services/fault.service');

describe('Fault Service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    // CREATE

    describe('create', () => {
        const validData = {
            equipmentId: 1,
            title: 'Equipment failure',
            description: 'Equipment is not working',
            severity: 'medium'
        };

        const user = { id: 10 };

        it('should create a fault report successfully', async () => {
            const equipment = {
                id: 1,
                name: 'Equipment 1'
            };

            const createdFault = {
                id: 5,
                ...validData,
                reportedBy: user.id
            };

            equipmentRepo.findById.mockResolvedValue(equipment);
            faultRepo.create.mockResolvedValue(createdFault);

            const result = await faultService.create(validData, user);

            expect(equipmentRepo.findById).toHaveBeenCalledWith(1);

            expect(faultRepo.create).toHaveBeenCalledWith({
                ...validData,
                reportedBy: user.id
            });

            expect(result).toEqual(createdFault);
        });

        it('should reject when equipment does not exist', async () => {
            equipmentRepo.findById.mockResolvedValue(null);

            await expect(
                faultService.create(validData, user)
            ).rejects.toMatchObject({
                statusCode: 404,
                message: 'Equipment not found.'
            });

            expect(faultRepo.create).not.toHaveBeenCalled();
        });

        it('should propagate equipment repository errors', async () => {
            equipmentRepo.findById.mockRejectedValue(
                new Error('Database error')
            );

            await expect(
                faultService.create(validData, user)
            ).rejects.toThrow('Database error');
        });

        it('should propagate fault repository creation errors', async () => {
            equipmentRepo.findById.mockResolvedValue({ id: 1 });

            faultRepo.create.mockRejectedValue(
                new Error('Insert failed')
            );

            await expect(
                faultService.create(validData, user)
            ).rejects.toThrow('Insert failed');
        });
    });

    // LIST

    describe('list', () => {
        it('should return all fault reports', () => {
            const reports = [
                { id: 1, status: 'open' },
                { id: 2, status: 'closed' }
            ];

            faultRepo.list.mockReturnValue(reports);

            const result = faultService.list();

            expect(faultRepo.list).toHaveBeenCalledWith(undefined);
            expect(result).toEqual(reports);
        });

        it('should return fault reports filtered by status', () => {
            const reports = [
                { id: 1, status: 'open' }
            ];

            faultRepo.list.mockReturnValue(reports);

            const result = faultService.list('open');

            expect(faultRepo.list).toHaveBeenCalledWith('open');
            expect(result).toEqual(reports);
        });

        it('should propagate repository errors', () => {
            faultRepo.list.mockImplementation(() => {
                throw new Error('Database error');
            });

            expect(() => faultService.list('open'))
                .toThrow('Database error');
        });
    });

    // UPDATE

    describe('update', () => {
        const existingFault = {
            id: 1,
            severity: 'medium',
            status: 'open'
        };

        it('should reject updating a nonexistent fault', async () => {
            faultRepo.findById.mockResolvedValue(null);

            await expect(
                faultService.update(999, { severity: 'high' })
            ).rejects.toMatchObject({
                statusCode: 404,
                message: 'Fault report not found.'
            });

            expect(faultRepo.update).not.toHaveBeenCalled();
            expect(userRepo.findById).not.toHaveBeenCalled();
        });

        it('should update an existing fault successfully', async () => {
            const updateData = {
                severity: 'high'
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
            expect(userRepo.findById).not.toHaveBeenCalled();
        });

        it('should reject assigning a fault to a normal user', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);

            userRepo.findById.mockResolvedValue({
                id: 5,
                role: 'user'
            });

            await expect(
                faultService.update(1, { assignedTo: 5 })
            ).rejects.toMatchObject({
                statusCode: 400,
                message: 'Faults can only be assigned to a technician, manager or admin.'
            });

            expect(userRepo.findById).toHaveBeenCalledWith(5);
            expect(faultRepo.update).not.toHaveBeenCalled();
        });

        it.each([
            'technician',
            'manager',
            'admin'
        ])('should allow assignment to %s', async (role) => {
            const updateData = { assignedTo: 5 };

            const updatedFault = {
                id: 1,
                assigned_to: 5
            };

            faultRepo.findById.mockResolvedValue(existingFault);

            userRepo.findById.mockResolvedValue({
                id: 5,
                role
            });

            faultRepo.update.mockResolvedValue(updatedFault);

            const result = await faultService.update(1, updateData);

            expect(userRepo.findById).toHaveBeenCalledWith(5);
            expect(faultRepo.update).toHaveBeenCalledWith(1, updateData);
            expect(result).toEqual(updatedFault);
        });

        it('should allow unknown assignee to reach repository', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);
            userRepo.findById.mockResolvedValue(null);

            faultRepo.update.mockResolvedValue({
                id: 1,
                assigned_to: 999
            });

            const result = await faultService.update(
                1,
                { assignedTo: 999 }
            );

            expect(faultRepo.update).toHaveBeenCalledWith(
                1,
                { assignedTo: 999 }
            );

            expect(result.assigned_to).toBe(999);
        });

        it('should allow clearing an assignee', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);

            faultRepo.update.mockResolvedValue({
                id: 1,
                assigned_to: null
            });

            const result = await faultService.update(
                1,
                { assignedTo: null }
            );

            expect(userRepo.findById).not.toHaveBeenCalled();

            expect(faultRepo.update).toHaveBeenCalledWith(
                1,
                { assignedTo: null }
            );

            expect(result.assigned_to).toBeNull();
        });

        it('should allow an update with assignedTo set to zero', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);

            faultRepo.update.mockResolvedValue({
                id: 1,
                assignedTo: 0
            });

            await faultService.update(1, {
                assignedTo: 0
            });

            expect(userRepo.findById).not.toHaveBeenCalled();
            expect(faultRepo.update).toHaveBeenCalled();
        });

        it('should propagate user repository errors', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);

            userRepo.findById.mockRejectedValue(
                new Error('User lookup failed')
            );

            await expect(
                faultService.update(1, { assignedTo: 5 })
            ).rejects.toThrow('User lookup failed');

            expect(faultRepo.update).not.toHaveBeenCalled();
        });

        it('should propagate fault repository update errors', async () => {
            faultRepo.findById.mockResolvedValue(existingFault);

            faultRepo.update.mockRejectedValue(
                new Error('Update failed')
            );

            await expect(
                faultService.update(1, { severity: 'high' })
            ).rejects.toThrow('Update failed');
        });
    });
});
