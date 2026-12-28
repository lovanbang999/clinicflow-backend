import { containsText, matchesSearch, toSearchTerm } from './search-text.util';

describe('search text', () => {
  it.each(['nguyen van an', 'NGUYỄN VĂN AN', '  Nguyễn   Văn An '])(
    'reads %p as the same person',
    (text) => expect(toSearchTerm(text)).toBe('nguyen van an'),
  );

  it('removes accents typed as separate characters', () => {
    expect(toSearchTerm('Đặng Thị Hường'.normalize('NFD'))).toBe(
      'dang thi huong',
    );
  });

  it('keeps codes and phone numbers readable', () => {
    expect(toSearchTerm('BN-2026-0001')).toBe('bn-2026-0001');
  });

  it('builds the Prisma filters', () => {
    expect(matchesSearch('Văn An')).toEqual({
      searchText: { contains: 'van an' },
    });
    expect(containsText(' INV-1 ')).toEqual({
      contains: 'INV-1',
      mode: 'insensitive',
    });
  });
});
