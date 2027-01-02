/**
 * Text as it is stored in the `searchText` columns: lower case, no accents,
 * single spaces. Keep in step with to_search_text() in the migration
 * search_and_guards; test/postgres.e2e-spec.ts compares the two.
 */
export function toSearchTerm(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Prisma filter for a `searchText` column. */
export const matchesSearch = (text: string) => ({
  searchText: { contains: toSearchTerm(text) },
});

/** Prisma filter for any other text column: letter case does not matter. */
export const containsText = (text: string) => ({
  contains: text.trim(),
  mode: 'insensitive' as const,
});
