import { createZodDto } from "nestjs-zod";
import { z } from "zod";

export const UpdateOwnProfileImageRequestSchema = z
  .object({
    objectKey: z
      .string({ error: "objectKey must be a string." })
      .trim()
      .min(1, "objectKey is required.")
      .max(512, "objectKey must not exceed 512 characters."),
    uploadToken: z
      .string({ error: "uploadToken must be a string." })
      .trim()
      .min(1, "uploadToken is required.")
      .max(2048, "uploadToken must not exceed 2048 characters."),
  })
  .strict();

export class UpdateOwnProfileImageRequestDto extends createZodDto(
  UpdateOwnProfileImageRequestSchema,
) {}
