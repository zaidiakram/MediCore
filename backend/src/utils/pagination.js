import { z } from 'zod';
import { AppError } from './AppError.js';

const schema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ?page=2&limit=20  ->  { page, limit, offset }
export function parsePagination(query) {
  const r = schema.safeParse({ page: query.page, limit: query.limit });
  if (!r.success) {
    throw new AppError(400, 'INVALID_PAGINATION', 'page must be 1 or more and limit between 1 and 100');
  }
  return { ...r.data, offset: (r.data.page - 1) * r.data.limit };
}