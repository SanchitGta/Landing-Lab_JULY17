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

function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export const createProjectSchema = z.object({
  url: z.string().trim().min(1, 'URL is required.').max(2048)
    .refine(isHttpUrl, 'Enter a valid http:// or https:// URL.'),
  name: z.string().trim().max(200).optional(),
});
