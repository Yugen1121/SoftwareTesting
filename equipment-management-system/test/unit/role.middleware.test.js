const roleMiddleware = require('../../src/middleware/role.middleware');

const run = (allowedRoles, req) => {
  const next = jest.fn();
  roleMiddleware(...allowedRoles)(req, {}, next);
  return next;
};

describe('Role middleware unit tests', () => {
  it('passes a 401 error to next when there is no authenticated user', () => {
    const next = run(['admin'], {});

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401, message: 'Authentication required.' });
  });

  it('calls next with no argument when the role is allowed', () => {
    const next = run(['admin'], { user: { role: 'admin' } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
  });

  it('passes a 403 error to next when the role is not allowed', () => {
    const next = run(['admin'], { user: { role: 'user' } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({
      statusCode: 403,
      message: 'You do not have permission to perform this action.'
    });
  });

  it('lets every role in a multi-role list through', () => {
    for (const role of ['manager', 'technician', 'admin']) {
      const next = run(['manager', 'technician', 'admin'], { user: { role } });

      expect(next).toHaveBeenCalledWith();
    }
  });

  it('rejects the normal user role from a staff-only list', () => {
    const next = run(['manager', 'technician', 'admin'], { user: { role: 'user' } });

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it('rejects everyone when no roles are allowed', () => {
    const next = run([], { user: { role: 'admin' } });

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it('treats role names as case-sensitive', () => {
    const next = run(['admin'], { user: { role: 'Admin' } });

    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });
});
