
const db = require('../../src/database/connection');
const userRepo = require('../../src/repositories/user.repository');

describe('User Repository Integration Tests', () => {
    let client;
    let existingUsers;

    const makeUser = (suffix, role = 'user') => ({
        fullName: `Test User ${suffix}`,
        email: `test.${suffix}.${Date.now()}@example.com`,
        passwordHash: 'hashedPassword123!',
        role
    });

    beforeEach(async () => {
        client = await db.pool.connect();

        await client.query('BEGIN');

        existingUsers = await userRepo.list(client);
    });

    afterEach(async () => {
        try {
            await client.query('ROLLBACK');
        } finally {
            client.release();
        }
    });

    afterAll(async () => {
        await db.pool.end();
    });

    // FIND BY EMAIL

    describe('findByEmail', () => {
        it('should return a user when email exists', async () => {
            const input = makeUser('email');

            const created = await userRepo.create(input, client);

            const user = await userRepo.findByEmail(
                created.email,
                client
            );

            expect(user).toBeDefined();
            expect(user.id).toBe(created.id);
            expect(user.email).toBe(created.email);
            expect(user.full_name).toBe(input.fullName);
            expect(user.role).toBe(input.role);
        });

        it('should return null when email does not exist', async () => {
            const user = await userRepo.findByEmail(
                'nonexistent.user.123456@example.com',
                client
            );

            expect(user).toBeNull();
        });
    });

    // FIND BY ID

    describe('findById', () => {
        it('should return a user when ID exists', async () => {
            const input = makeUser('id');

            const created = await userRepo.create(input, client);

            const user = await userRepo.findById(
                created.id,
                client
            );

            expect(user).toBeDefined();
            expect(user.id).toBe(created.id);
            expect(user.full_name).toBe(input.fullName);
            expect(user.email).toBe(input.email);
            expect(user.role).toBe(input.role);
        });

        it('should return null when ID does not exist', async () => {
            const user = await userRepo.findById(
                -999999,
                client
            );

            expect(user).toBeNull();
        });
    });

    // CREATE

    describe('create', () => {
        it('should create a user successfully', async () => {
            const input = makeUser('create');

            const user = await userRepo.create(input, client);

            expect(user).toBeDefined();
            expect(user.id).toBeDefined();
            expect(user.full_name).toBe(input.fullName);
            expect(user.email).toBe(input.email);
            expect(user.created_at).toBeDefined();
        });

        it('should use the default role when role is omitted', async () => {
            const input = makeUser('default');

            delete input.role;

            const user = await userRepo.create(input, client);

            expect(user).toBeDefined();
            expect(user.id).toBeDefined();

            const found = await userRepo.findById(
                user.id,
                client
            );

            expect(found.role).toBe('user');
        });

        it('should create a user with an explicitly provided role', async () => {
            const input = makeUser('explicit', 'admin');

            const user = await userRepo.create(input, client);

            const found = await userRepo.findById(
                user.id,
                client
            );

            expect(found.role).toBe('admin');
        });
    });

    // LIST

    describe('list', () => {
        it('should return all users', async () => {
            const inputs = [
                makeUser('list1'),
                makeUser('list2'),
                makeUser('list3')
            ];

            const created = [];

            for (const input of inputs) {
                created.push(
                    await userRepo.create(input, client)
                );
            }

            const users = await userRepo.list(client);

            expect(Array.isArray(users)).toBe(true);

            expect(users.length).toBe(
                existingUsers.length + 3
            );

            for (const expected of created) {
                const found = users.find(
                    user => user.id === expected.id
                );

                expect(found).toBeDefined();
                expect(found.email).toBe(expected.email);
                expect(found.full_name).toBe(expected.full_name);
            }
        });

        it('should return an array when no users are available', async () => {
            const users = await userRepo.list({
                query: jest.fn().mockResolvedValue({
                    rows: []
                })
            });

            expect(users).toEqual([]);
        });
    });
});
