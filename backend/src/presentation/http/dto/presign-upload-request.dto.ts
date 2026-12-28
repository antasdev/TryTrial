import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { UPLOAD_PURPOSES } from "../../../application/uploads/upload-policy";

export const PresignUploadRequestSchema = z
  .object({
    purpose: z.enum(UPLOAD_PURPOSES, {
      error: "Upload purpose must be one of the supported upload purposes.",
    }),
    contentType: z
      .string({ error: "Content type must be a string." })
      .trim()
      .min(1, "Content type is required.")
      .max(100, "Content type must not exceed 100 characters.")
      .transform((value) => value.toLowerCase()),
    fileSize: z
      .number({ error: "File size must be an integer number of bytes." })
      .int("File size must be an integer.")
      .min(1, "File size must be at least 1 byte."),
  })
  .strict();

export class PresignUploadRequestDto extends createZodDto(
  PresignUploadRequestSchema,
) {}
