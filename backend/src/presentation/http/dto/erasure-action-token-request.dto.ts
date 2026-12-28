import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const ErasureActionTokenRequestSchema = z
  .object({
    erasureActionToken: z
      .string({ error: "Erasure action token is required." })
      .trim()
      .min(1, "Erasure action token is required.")
      .max(512, "Erasure action token is invalid."),
  })
  .strict();

export class ErasureActionTokenRequestDto extends createZodDto(
  ErasureActionTokenRequestSchema,
) {}
