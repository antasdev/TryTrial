import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const UserIdParamsSchema = z
  .object({
    userId: z
      .string({ error: "User ID must be a string." })
      .trim()
      .pipe(z.uuid("User ID must be a valid UUID."))
      .transform((value) => value.toLowerCase()),
  })
  .strict();

export class UserIdParamsDto extends createZodDto(UserIdParamsSchema) {}
