import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const ResetPasswordRequestSchema = z.object({
  token: z
    .string({ error: "Reset token is required." })
    .trim()
    .min(1, "Reset token is required.")
    .max(512, "Reset token is invalid."),
  newPassword: z
    .string({ error: "New password is required." })
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password must not exceed 128 characters.")
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
    .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
    .regex(/[0-9]/, "Password must contain at least one number.")
    .regex(
      /[^A-Za-z0-9]/,
      "Password must contain at least one special character.",
    ),
});

export class ResetPasswordRequestDto extends createZodDto(
  ResetPasswordRequestSchema,
) {}
