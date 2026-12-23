import { z } from 'zod';

export const registerSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
  displayName: z.string().min(1),
});
export type RegisterRequest = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email(),
  password: z.string(),
});
export type LoginRequest = z.infer<typeof loginSchema>;

// The body is optional while cookie clients are still supported: they send no
// body and the controller falls back to the refresh_token cookie.
export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .optional();
export type RefreshRequest = z.infer<typeof refreshSchema>;

export const logoutSchema = z
  .object({
    refreshToken: z.string().min(1).optional(),
  })
  .optional();
export type LogoutRequest = z.infer<typeof logoutSchema>;
