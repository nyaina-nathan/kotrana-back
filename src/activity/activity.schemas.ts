import { z } from 'zod';

const dateOnly = z.iso.date();

export const activityQuerySchema = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'from must be on or before to',
    path: ['from'],
  });

export type ActivityQuery = z.infer<typeof activityQuerySchema>;
