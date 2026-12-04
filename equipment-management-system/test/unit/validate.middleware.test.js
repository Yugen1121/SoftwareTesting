const Joi = require('joi');
const validate = require('../../src/middleware/validate.middleware');

const schema = Joi.object({
  name: Joi.string().min(3).required(),
  quantity: Joi.number().integer().min(1).required(),
  when: Joi.date().iso()
});

const run = (req, property) => {
  const next = jest.fn();
  validate(schema, property)(req, {}, next);
  return next;
};

describe('Validate middleware unit tests', () => {
  it('calls next with no argument for valid data and keeps it', () => {
    const req = { body: { name: 'Lab', quantity: 1 } };

    const next = run(req);

    expect(next).toHaveBeenCalledWith();
    expect(req.body).toEqual({ name: 'Lab', quantity: 1 });
  });

  it('replaces the body with the converted values', () => {
    const req = { body: { name: 'Lab', quantity: '2', when: '2026-12-01T10:00:00.000Z' } };

    run(req);

    expect(req.body.quantity).toBe(2);
    expect(req.body.when).toBeInstanceOf(Date);
    expect(req.body.when.toISOString()).toBe('2026-12-01T10:00:00.000Z');
  });

  it('removes unknown fields instead of rejecting them', () => {
    const req = { body: { name: 'Lab', quantity: 1, isAdmin: true, role: 'admin' } };

    const next = run(req);

    expect(next).toHaveBeenCalledWith();
    expect(req.body).toEqual({ name: 'Lab', quantity: 1 });
  });

  it('accepts the boundary values (3 characters, quantity 1)', () => {
    const next = run({ body: { name: 'abc', quantity: 1 } });

    expect(next).toHaveBeenCalledWith();
  });

  it('rejects values just below the boundaries (2 characters, quantity 0)', () => {
    const next = run({ body: { name: 'ab', quantity: 0 } });

    const error = next.mock.calls[0][0];
    expect(error).toMatchObject({ statusCode: 400, message: 'Validation failed.' });
    expect(error.details).toHaveLength(2);
  });

  it('reports every invalid field at once, not just the first', () => {
    const next = run({ body: { quantity: 'many', when: 'not a date' } });

    const error = next.mock.calls[0][0];
    expect(next).toHaveBeenCalledTimes(1);
    expect(error.statusCode).toBe(400);
    expect(error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('validates req.query when property is "query" and leaves the body alone', () => {
    const req = { query: { name: 'Lab', quantity: '3' }, body: { untouched: true } };

    const next = run(req, 'query');

    expect(next).toHaveBeenCalledWith();
    expect(req.query).toEqual({ name: 'Lab', quantity: 3 });
    expect(req.body).toEqual({ untouched: true });
  });

  it('does not change the request when validation fails', () => {
    const req = { body: { name: 'ab', quantity: '5' } };

    run(req);

    expect(req.body).toEqual({ name: 'ab', quantity: '5' });
  });
});
