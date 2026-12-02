const schemas = require('../../src/validators/schemas');
const { strongPasswordRegex } = require('../../src/utils/passwordPolicy');

const valid = { fullName: 'Alice Smith', email: 'alice@example.com', password: 'StrongPass123!' };
const check = (overrides) => schemas.register.validate({ ...valid, ...overrides }, { abortEarly: false });

describe('Register schema unit tests', () => {
  it('accepts a valid registration', () => {
    expect(check({}).error).toBeUndefined();
  });

  it('requires a full name of at least 5 characters', () => {
    expect(check({ fullName: 'Alic' }).error).toBeDefined();
    expect(check({ fullName: 'Alice' }).error).toBeUndefined();
  });

  it.each([
    ['no upper-case letter', 'strongpass123!'],
    ['no lower-case letter', 'STRONGPASS123!'],
    ['no digit', 'StrongPass!!!!'],
    ['no symbol', 'StrongPass1234'],
    ['fewer than 8 characters', 'Ab1!xyz']
  ])('rejects a password with %s', (_, password) => {
    const { error } = check({ password });

    expect(error).toBeDefined();
    expect(error.details[0].message).toContain('Password must be at least 8 characters');
  });

  it('accepts a password of exactly 72 bytes and rejects one of 73 bytes', () => {
    const atLimit = 'Aa1!' + 'x'.repeat(68);
    const overLimit = 'Aa1!' + 'x'.repeat(69);

    expect(check({ password: atLimit }).error).toBeUndefined();
    expect(check({ password: overLimit }).error.details[0].message).toBe('Password must not exceed 72 bytes.');
  });

  it('counts bytes, not characters, so a short multibyte password can be too long', () => {
    const multibyte = 'Aa1!' + 'é'.repeat(36);

    expect(multibyte.length).toBeLessThan(72);
    expect(check({ password: multibyte }).error.details[0].message).toBe('Password must not exceed 72 bytes.');
  });

  it('uses the same password rule as the auth service', () => {
    expect(strongPasswordRegex.test(valid.password)).toBe(true);
    expect(strongPasswordRegex.test('weak')).toBe(false);
  });

  it('does not apply the password policy to login', () => {
    expect(schemas.login.validate({ email: 'alice@example.com', password: 'weak' }).error).toBeUndefined();
  });
});
