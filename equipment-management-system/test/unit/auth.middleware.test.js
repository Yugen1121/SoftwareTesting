jest.mock('../../src/repositories/user.repository', () => ({
  findById: jest.fn()
}));

const jwt = require('jsonwebtoken');
const userRepository = require('../../src/repositories/user.repository');
const authMiddleware = require('../../src/middleware/auth.middleware');

const secret = process.env.JWT_SECRET;
const activeUser = { id: 7, email: 'ada@example.com', full_name: 'Ada Admin', role: 'user', is_active: true };

const sign = (payload = { sub: '7' }, key = secret, options = { expiresIn: '1h' }) => jwt.sign(payload, key, options);

const run = async (authorization) => {
  const req = { headers: authorization === undefined ? {} : { authorization } };
  const next = jest.fn();
  await authMiddleware(req, {}, next);
  return { req, next, error: next.mock.calls[0] && next.mock.calls[0][0] };
};

describe('Auth middleware unit tests', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    userRepository.findById.mockResolvedValue(activeUser);
  });

  it('rejects a request with no Authorization header', async () => {
    const { error } = await run(undefined);

    expect(error).toMatchObject({ statusCode: 401, message: 'Authentication token required.' });
    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('rejects a header that does not use the Bearer scheme', async () => {
    const { error } = await run(`Basic ${sign()}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Authentication token required.' });
  });

  it('treats the scheme as case-sensitive (lower-case "bearer" is rejected)', async () => {
    const { error } = await run(`bearer ${sign()}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Authentication token required.' });
  });

  it('rejects a token signed with a different secret', async () => {
    const { error } = await run(`Bearer ${sign({ sub: '7' }, 'a-completely-different-secret-value-123456')}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Invalid or expired authentication token.' });
    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('rejects an expired token', async () => {
    const { error } = await run(`Bearer ${sign({ sub: '7' }, secret, { expiresIn: -60 })}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Invalid or expired authentication token.' });
  });

  it('rejects an unsigned token that claims the "none" algorithm', async () => {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: '7' })}.`;

    const { error } = await run(`Bearer ${unsigned}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Invalid or expired authentication token.' });
    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('rejects a valid token when the user no longer exists', async () => {
    userRepository.findById.mockResolvedValue(null);

    const { error } = await run(`Bearer ${sign()}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'User account is unavailable.' });
  });

  it('rejects a valid token when the user is deactivated', async () => {
    userRepository.findById.mockResolvedValue({ ...activeUser, is_active: false });

    const { error } = await run(`Bearer ${sign()}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'User account is unavailable.' });
  });

  it('sets req.user from the database row and calls next with no argument', async () => {
    const { req, next } = await run(`Bearer ${sign()}`);

    expect(userRepository.findById).toHaveBeenCalledWith('7');
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual({ id: 7, email: 'ada@example.com', fullName: 'Ada Admin', role: 'user' });
  });

  it('takes the role from the database, not from the token payload', async () => {
    const { req } = await run(`Bearer ${sign({ sub: '7', role: 'admin' })}`);

    expect(req.user.role).toBe('user');
  });

  it('rejects a token whose subject is not a whole number without querying the database', async () => {
    const { error } = await run(`Bearer ${sign({ sub: 'abc' })}`);

    expect(error).toMatchObject({ statusCode: 401, message: 'Invalid or expired authentication token.' });
    expect(userRepository.findById).not.toHaveBeenCalled();
  });

  it('passes an unexpected repository error to next unchanged', async () => {
    const failure = new Error('database is down');
    userRepository.findById.mockRejectedValue(failure);

    const { error } = await run(`Bearer ${sign()}`);

    expect(error).toBe(failure);
  });
});
