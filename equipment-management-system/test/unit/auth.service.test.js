
const bcrypt = require('bcrypt');

jest.mock('../../src/repositories/user.repository', () => ({
    findByEmail: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    list: jest.fn()
}));

const users = require('../../src/repositories/user.repository');
const auth = require('../../src/services/auth.service');

describe('Auth Service', () => {
    let validUser;

    beforeEach(() => {
        jest.clearAllMocks();

        validUser = {
            fullName: 'John Smith',
            email: 'john@example.com',
            password: 'StrongPass123!',
            role: 'user'
        };

        users.findByEmail.mockResolvedValue(null);

        users.create.mockImplementation(async (user) => ({
            id: 1,
            ...user
        }));
    });

    describe('Registration', () => {
        it('should register a user successfully', async () => {
            const result = await auth.register(validUser);

            expect(result).toEqual(expect.objectContaining({
                id: 1,
                fullName: 'John Smith',
                email: 'john@example.com',
                role: 'user'
            }));

            expect(result.passwordHash).toBeDefined();
            expect(result.passwordHash).not.toBe(validUser.password);
            expect(users.findByEmail).toHaveBeenCalledWith(validUser.email);
            expect(users.create).toHaveBeenCalledTimes(1);
        });


        it('should use default role when role is not provided', async () => {
            const { role, ...user } = validUser;

            await auth.register(user);

            expect(users.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    role: 'user'
                })
            );
        });

        it('should reject non-string full name', async () => {
            await expect(auth.register({
                ...validUser,
                fullName: 123
            })).rejects.toThrow(
                'Full name must be at least 5 characters long.'
            );

            expect(users.create).not.toHaveBeenCalled();
        });

        it('should reject short full name', async () => {
            await expect(auth.register({
                ...validUser,
                fullName: 'John'
            })).rejects.toThrow(
                'Full name must be at least 5 characters long.'
            );
        });

        it('should reject non-string email', async () => {
            await expect(auth.register({
                ...validUser,
                email: 123
            })).rejects.toThrow(
                'Please provide a valid email address.'
            );
        });

        it('should reject invalid email', async () => {
            await expect(auth.register({
                ...validUser,
                email: 'invalid-email'
            })).rejects.toThrow(
                'Please provide a valid email address.'
            );

            expect(users.findByEmail).not.toHaveBeenCalled();
        });

        it('should reject non-string password', async () => {
            await expect(auth.register({
                ...validUser,
                password: 123
            })).rejects.toThrow(
                'Password must be at least 8 characters'
            );
        });

        it('should reject weak password', async () => {
            await expect(auth.register({
                ...validUser,
                password: 'weak'
            })).rejects.toThrow(
                'Password must be at least 8 characters'
            );
        });

        it('should reject an existing email', async () => {
            users.findByEmail.mockResolvedValue({
                id: 2,
                email: validUser.email
            });

            await expect(auth.register(validUser)).rejects.toThrow(
                'Email is already registered.'
            );

            expect(users.create).not.toHaveBeenCalled();
        });

        it('should reject if user creation fails', async () => {
            users.create.mockRejectedValue(
                new Error('Database error')
            );

            await expect(auth.register(validUser)).rejects.toThrow(
                'Database error'
            );
        });
    });

    describe('Login', () => {
        let hashedPassword;
        let loginUser;

        beforeEach(async () => {
            hashedPassword = await bcrypt.hash(
                'StrongPass123!',
                4
            );

            loginUser = {
                id: 1,
                full_name: 'John Smith',
                email: 'john@example.com',
                role: 'user',
                is_active: true,
                password_hash: hashedPassword
            };
        });

        it.each([
            [123],
            ['invalid-email'],
            ['email.com'],
            ['test@.com'],
            ['test@example']
        ])('should reject invalid email: %s', async (email) => {
            await expect(auth.login({
                email,
                password: 'StrongPass123!'
            })).rejects.toThrow(
                'Please provide a valid email address.'
            );

            expect(users.findByEmail).not.toHaveBeenCalled();
        });

        it.each([
            [123],
            ['weak'],
            ['Weakpass'],
            ['Weak12345'],
            ['weak12345!'],
            ['WEAK12345!'],
            ['12345678!']
        ])('should reject invalid password: %s', async (password) => {
            await expect(auth.login({
                email: 'john@example.com',
                password
            })).rejects.toThrow(
                'Password must be at least 8 characters'
            );

            expect(users.findByEmail).not.toHaveBeenCalled();
        });

        it('should reject an unregistered user', async () => {
            users.findByEmail.mockResolvedValue(null);

            await expect(auth.login({
                email: 'john@example.com',
                password: 'StrongPass123!'
            })).rejects.toThrow(
                'Invalid email or password.'
            );
        });

        it('should reject an inactive user', async () => {
            users.findByEmail.mockResolvedValue({
                ...loginUser,
                is_active: false
            });

            await expect(auth.login({
                email: loginUser.email,
                password: 'StrongPass123!'
            })).rejects.toThrow(
                'Invalid email or password.'
            );
        });

        it('should reject incorrect password', async () => {
            users.findByEmail.mockResolvedValue(loginUser);

            await expect(auth.login({
                email: loginUser.email,
                password: 'WrongPass123!'
            })).rejects.toThrow(
                'Invalid email or password.'
            );
        });

        it('should login successfully and return JWT token', async () => {
            users.findByEmail.mockResolvedValue(loginUser);

            const response = await auth.login({
                email: loginUser.email,
                password: 'StrongPass123!'
            });

            expect(response).toEqual(expect.objectContaining({
                token: expect.any(String),
                tokenType: 'Bearer',
                user: {
                    id: 1,
                    fullName: 'John Smith',
                    email: 'john@example.com',
                    role: 'user'
                }
            }));

            expect(response.expiresIn).toBeDefined();
            expect(response.token.length).toBeGreaterThan(0);
        });
    });
});
