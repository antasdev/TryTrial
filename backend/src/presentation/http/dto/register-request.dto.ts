import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const RegisterRequestSchema = z.object({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .toLowerCase()
    .email("Must be a valid email address.")
    .max(255, "Email must not exceed 255 characters."),
  password: z
    .string({ error: "Password is required." })
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password must not exceed 128 characters.")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
    .regex(/[0-9]/, "Password must contain at least one number.")
    .regex(
      /[^A-Za-z0-9]/,
      "Password must contain at least one special character.",
    ),
  userName: z
    .string({ error: "Username is required." })
    .trim()
    .toLowerCase()
    .min(1, "Username is required.")
    .min(3, "Username must be at least 3 characters long.")
    .max(50, "Username must not exceed 50 characters.")
    .regex(
      /^[a-z0-9_]+$/,
      "Username may contain only letters, numbers, and underscores.",
    )
    .regex(/[a-z]/, "Username must contain at least one letter."),
  displayName: z
    .string({ error: "Display name is required." })
    .trim()
    .min(1, "Display name is required.")
    .min(2, "Display name must be at least 2 characters long.")
    .max(100, "Display name must not exceed 100 characters.")
    .regex(/\p{L}/u, "Display name must contain at least one letter.")
    .regex(
      /^[\p{L}\p{M}\s.'’-]+$/u,
      "Display name may contain only letters, spaces, hyphens, apostrophes, and periods.",
    ),
});

export class RegisterRequestDto extends createZodDto(RegisterRequestSchema) {}
