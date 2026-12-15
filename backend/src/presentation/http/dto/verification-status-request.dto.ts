import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const VerificationStatusRequestSchema = z.object({
  verificationToken: z
    .string({ error: "Verification token is required." })
    .trim()
    .min(1, "Verification token is required.")
    .max(512, "Verification token is invalid."),
});

export class VerificationStatusRequestDto extends createZodDto(
  VerificationStatusRequestSchema,
) {}
