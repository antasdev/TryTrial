import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const VerifyEmailRequestSchema = z.object({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .toLowerCase()
    .email("Must be a valid email address.")
    .max(255, "Email must not exceed 255 characters."),
  otp: z
    .string({ error: "OTP is required." })
    .trim()
    .regex(/^\d{6}$/, "OTP must be a 6-digit numeric code."),
});

export class VerifyEmailRequestDto extends createZodDto(
  VerifyEmailRequestSchema,
) {}
