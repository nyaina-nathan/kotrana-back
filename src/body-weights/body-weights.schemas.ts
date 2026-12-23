import { z } from 'zod';
import { isValidDateOnly } from './body-weights.dates.js';

const dateOnly = z.iso
  .date()
  .refine(isValidDateOnly, { message: 'Invalid calendar date' });

const weightKg = z.number().gt(0).max(999.999);

export const createBodyWeightSchema = z.object({
  weightKg,
  measuredOn: dateOnly.optional(),
});

export const listBodyWeightsQuerySchema = z
  .object({
    from: dateOnly.optional(),
    to: dateOnly.optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: 'from must be on or before to',
    path: ['from'],
  });

export type CreateBodyWeightRequest = z.infer<typeof createBodyWeightSchema>;
export type ListBodyWeightsQuery = z.infer<typeof listBodyWeightsQuerySchema>;
