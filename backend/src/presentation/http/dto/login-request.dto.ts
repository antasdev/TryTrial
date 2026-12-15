import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const LoginRequestSchema = z.object({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .toLowerCase()
    .email("Must be a valid email address.")
    .max(255, "Email must not exceed 255 characters."),
  password: z
    .string({ error: "Password is required." })
    .min(1, "Password is required.")
    .max(128, "Password must not exceed 128 characters."),
});

export class LoginRequestDto extends createZodDto(LoginRequestSchema) {}
