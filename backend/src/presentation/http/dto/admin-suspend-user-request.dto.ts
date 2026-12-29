import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const AdminSuspendUserRequestSchema = z
  .object({
    reason: z
      .string({ error: "Suspension reason must be a string." })
      .trim()
      .max(500, "Suspension reason must not exceed 500 characters.")
      .optional(),
  })
  .strict();

export class AdminSuspendUserRequestDto extends createZodDto(
  AdminSuspendUserRequestSchema,
) {}
