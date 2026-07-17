import { z } from 'zod';

// .trim()/.toLowerCase() on email normalizes case/whitespace once at the validation
// boundary, so every db.user.findUnique({ where: { email } }) call and the unique
// constraint agree on the same canonical form.
export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});
