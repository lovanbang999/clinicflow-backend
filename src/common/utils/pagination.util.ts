import { PaginationMeta } from '../interfaces/api-response.interface';

export function buildPagination(
  total: number,
  page: number,
  limit: number,
): PaginationMeta {
  return { total, page, limit, totalPages: Math.ceil(total / limit) };
}

/** Number of rows to skip for a 1-based page. */
export function getSkip(page: number, limit: number): number {
  return (page - 1) * limit;
}
