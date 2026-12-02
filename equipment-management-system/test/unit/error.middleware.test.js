jest.mock('../../src/config/logger', () => ({ error: jest.fn() }));

const logger = require('../../src/config/logger');
const ApiError = require('../../src/utils/ApiError');
const errorMiddleware = require('../../src/middleware/error.middleware');

const run = (error, handler = errorMiddleware) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  handler(error, { originalUrl: '/api/test' }, res, jest.fn());
  return { res, status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
};

describe('Error middleware unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the status and message of an ApiError', () => {
    const { status, body } = run(new ApiError(404, 'Equipment not found.'));

    expect(status).toBe(404);
    expect(body).toEqual({ success: false, message: 'Equipment not found.' });
  });

  it('includes validation details when the error has them', () => {
    const { body } = run(new ApiError(400, 'Validation failed.', ['"name" is required']));

    expect(body.details).toEqual(['"name" is required']);
  });

  it('leaves out details when the error has none', () => {
    const { body } = run(new ApiError(404, 'Not here.'));

    expect(body).not.toHaveProperty('details');
  });

  it.each([
    ['23P01', 409, 'This equipment is already booked for part or all of that time range.'],
    ['23505', 409, 'A record with that unique value already exists.'],
    ['23503', 400, 'The request references a record that does not exist.'],
    ['23514', 400, 'The supplied data is invalid.'],
    ['22P02', 400, 'The supplied data is invalid.']
  ])('maps PostgreSQL code %s to %i', (code, expectedStatus, expectedMessage) => {
    const error = Object.assign(new Error('raw database message with table names'), { code });

    const { status, body } = run(error);

    expect(status).toBe(expectedStatus);
    expect(body.message).toBe(expectedMessage);
  });

  it('turns a foreign key violation on a record that is still referenced into a 409', () => {
    const error = Object.assign(new Error('update or delete on table "equipment" violates foreign key constraint'), {
      code: '23503',
      detail: 'Key (id)=(1) is still referenced from table "faults".'
    });

    const { status, body } = run(error);

    expect(status).toBe(409);
    expect(body).toEqual({ success: false, message: 'This record cannot be deleted because other records depend on it.' });
  });

  it('keeps the 400 for a foreign key violation that points at a missing record', () => {
    const error = Object.assign(new Error('insert or update on table "faults" violates foreign key constraint'), {
      code: '23503',
      detail: 'Key (equipment_id)=(999) is not present in table "equipment".'
    });

    const { status, body } = run(error);

    expect(status).toBe(400);
    expect(body.message).toBe('The request references a record that does not exist.');
  });

  it('turns a plain Error into a 500 with its message', () => {
    const { status, body } = run(new Error('boom'));

    expect(status).toBe(500);
    expect(body).toEqual({ success: false, message: 'boom' });
  });

  it('uses a generic message when the error has none', () => {
    const { status, body } = run({});

    expect(status).toBe(500);
    expect(body.message).toBe('Internal server error');
  });

  it('does not include a stack trace outside development', () => {
    const { body } = run(new Error('boom'));

    expect(body).not.toHaveProperty('stack');
  });

  describe('in the development environment', () => {
    let developmentHandler;

    beforeAll(() => {
      jest.resetModules();
      jest.doMock('../../src/config/config', () => ({ env: 'development' }));
      jest.doMock('../../src/config/logger', () => ({ error: jest.fn() }));
      developmentHandler = require('../../src/middleware/error.middleware');
    });

    afterAll(() => {
      jest.dontMock('../../src/config/config');
      jest.resetModules();
    });

    it('includes the stack trace for a 500 error', () => {
      const error = new Error('boom');

      const { body } = run(error, developmentHandler);

      expect(body.stack).toBe(error.stack);
    });

    it('still hides the stack trace for errors that are not 500', () => {
      const { body } = run(new ApiError(404, 'Not here.'), developmentHandler);

      expect(body).not.toHaveProperty('stack');
    });
  });

  it('logs every error once with its status, path and stack', () => {
    const error = new ApiError(403, 'Nope.');

    run(error);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('Nope.', {
      status: 403,
      path: '/api/test',
      stack: error.stack
    });
  });

  it('maps a NOT NULL violation (23502) to a 400 without exposing the raw database message', () => {
    const error = Object.assign(new Error('null value in column "name" of relation "equipment" violates not-null constraint'), {
      code: '23502'
    });

    const { status, body } = run(error);

    expect(status).toBe(400);
    expect(body.message).toBe('A required value is missing.');
  });

  it.each([200, 302, 99999, '404', 404.5, null])('falls back to 500 when the error carries the invalid statusCode %p', (statusCode) => {
    const { status } = run(Object.assign(new Error('odd'), { statusCode }));

    expect(status).toBe(500);
  });

  it.each([400, 404, 599])('keeps a valid error statusCode of %i', (statusCode) => {
    const { status } = run(Object.assign(new Error('fine'), { statusCode }));

    expect(status).toBe(statusCode);
  });
});
