import { sortByForeignKeys } from './migrate-mysql-to-postgres';

describe('sortByForeignKeys', () => {
  it('puts parents before children', () => {
    const sorted = sortByForeignKeys(
      ['payments', 'invoices', 'bookings', 'users'],
      [
        { child: 'payments', parent: 'invoices' },
        { child: 'invoices', parent: 'bookings' },
        { child: 'bookings', parent: 'users' },
      ],
    );
    expect(sorted).toEqual(['users', 'bookings', 'invoices', 'payments']);
  });

  it('accepts a table that points at itself', () => {
    expect(
      sortByForeignKeys(
        ['bookings'],
        [{ child: 'bookings', parent: 'bookings' }],
      ),
    ).toEqual(['bookings']);
  });

  it('stops when two tables point at each other', () => {
    expect(() =>
      sortByForeignKeys(
        ['a', 'b'],
        [
          { child: 'a', parent: 'b' },
          { child: 'b', parent: 'a' },
        ],
      ),
    ).toThrow('a, b');
  });
});
