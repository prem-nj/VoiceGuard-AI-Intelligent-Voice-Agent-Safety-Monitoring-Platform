import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export const bootstrapAdminSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase().optional(),
  password: z
    .string()
    .min(8, 'Admin password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});
