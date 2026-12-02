const { getPagination } = require('../../src/utils/pagination');

describe('Pagination unit tests', () => {
  it('uses page 1 and limit 20 when nothing is supplied', () => {
    expect(getPagination({})).toEqual({ page: 1, limit: 20, offset: 0 });
  });

  it('raises a limit of 0 to 1 instead of using the default', () => {
    expect(getPagination({ limit: '0' }).limit).toBe(1);
  });

  it.each([
    ['1', 1],
    ['100', 100],
    ['101', 100],
    ['-5', 1]
  ])('clamps limit %s to %i', (limit, expected) => {
    expect(getPagination({ limit }).limit).toBe(expected);
  });

  it.each(['abc', '', undefined])('falls back to the default limit for %p', (limit) => {
    expect(getPagination({ limit }).limit).toBe(20);
  });

  it.each([
    ['0', 1],
    ['-2', 1],
    ['3', 3],
    ['abc', 1]
  ])('treats page %s as page %i', (page, expected) => {
    expect(getPagination({ page }).page).toBe(expected);
  });

  it('calculates the offset from the page and the limit', () => {
    expect(getPagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, offset: 20 });
  });
});
