import { z } from 'zod';
import { WEEKDAYS, type SplitDays } from './split.types.js';

const dayLabel = z.string().trim().min(1).max(50);

const daysShape = Object.fromEntries(
  WEEKDAYS.map((day) => [day, dayLabel]),
) as { [K in keyof SplitDays]: typeof dayLabel };

export const splitDaysSchema: z.ZodType<SplitDays> = z
  .object(daysShape)
  .strict();

export const createSplitSchema = z.object({
  days: splitDaysSchema,
  isActive: z.boolean().optional(),
});

export const updateSplitSchema = z
  .object({
    days: splitDaysSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((body) => body.days !== undefined || body.isActive !== undefined, {
    message: 'At least one of days or isActive must be provided',
  });

export type CreateSplitRequest = z.infer<typeof createSplitSchema>;
export type UpdateSplitRequest = z.infer<typeof updateSplitSchema>;
