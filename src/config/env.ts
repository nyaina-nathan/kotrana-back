import { z } from 'zod';

const frontendUrls = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter((origin) => origin.length > 0),
  )
  .pipe(z.array(z.url()).min(1));

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    ACCESS_TOKEN_TTL: z.string().default('15m'),
    REFRESH_TOKEN_TTL: z.string().default('30d'),
    REFRESH_TOKEN_ABSOLUTE_TTL: z.string().default('90d'),
    COOKIE_SECURE: z.stringbool().optional(),
    // Comma-separated list of allowed browser origins.
    FRONTEND_URLS: z.string().optional(),
    // Deprecated single-origin alias, still accepted when FRONTEND_URLS is unset.
    FRONTEND_URL: z.string().optional(),
  })
  .transform((env, ctx) => {
    const raw = env.FRONTEND_URLS ?? env.FRONTEND_URL;
    if (raw === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['FRONTEND_URLS'],
        message: 'FRONTEND_URLS is required',
      });
      return z.NEVER;
    }
    const parsed = frontendUrls.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: 'custom',
          path: ['FRONTEND_URLS'],
          message: issue.message,
        });
      }
      return z.NEVER;
    }
    return { ...env, FRONTEND_URLS: parsed.data };
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  return envSchema.parse(config);
}
