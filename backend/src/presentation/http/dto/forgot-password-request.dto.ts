import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const ForgotPasswordRequestSchema = z.object({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .toLowerCase()
    .email("Must be a valid email address.")
    .max(255, "Email must not exceed 255 characters."),
});

export class ForgotPasswordRequestDto extends createZodDto(
  ForgotPasswordRequestSchema,
) {}
