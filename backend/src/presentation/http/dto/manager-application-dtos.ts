import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../../domain/enums/manager-application-status.enum";

const PHONE_NUMBER_PATTERN = /^[0-9+\-\s()]+$/;

const optionalNullableText = (fieldLabel: string, maxLength: number) =>
  z
    .string({ error: `${fieldLabel} must be a string.` })
    .trim()
    .min(1, `${fieldLabel} must not be empty.`)
    .max(maxLength, `${fieldLabel} must not exceed ${maxLength} characters.`)
    .nullable()
    .optional();

function parsePositiveIntegerQuery(
  fieldLabel: string,
  options: { min: number; max?: number; defaultValue: number },
) {
  const baseSchema = z
    .number({ error: `${fieldLabel} must be an integer.` })
    .int(`${fieldLabel} must be an integer.`)
    .min(options.min, `${fieldLabel} must be at least ${options.min}.`);

  const boundedSchema =
    options.max !== undefined
      ? baseSchema.max(
          options.max,
          `${fieldLabel} must not exceed ${options.max}.`,
        )
      : baseSchema;

  return z.preprocess((value) => {
    if (value === undefined) {
      return options.defaultValue;
    }
    if (typeof value === "number") {
      return value;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length === 0 || !/^\d+$/.test(trimmed)) {
        return Number.NaN;
      }
      return Number.parseInt(trimmed, 10);
    }
    return Number.NaN;
  }, boundedSchema);
}

export const SubmitManagerApplicationRequestSchema = z
  .object({
    reason: optionalNullableText("Application reason", 2000),
    proofDocumentKey: z
      .string({ error: "Supporting proof document key must be a string." })
      .trim()
      .min(1, "Supporting proof document key is required.")
      .max(512, "Supporting proof document key must not exceed 512 characters."),
    proofUploadToken: z
      .string({ error: "Supporting proof upload token must be a string." })
      .trim()
      .min(1, "Supporting proof upload token is required.")
      .max(2048, "Supporting proof upload token must not exceed 2048 characters."),
    proposedClubName: z
      .string({ error: "Proposed club name must be a string." })
      .trim()
      .min(2, "Proposed club name must be at least 2 characters.")
      .max(150, "Proposed club name must not exceed 150 characters."),
    proposedDescription: optionalNullableText("Proposed description", 2000),
    proposedLocation: z
      .string({ error: "Proposed location must be a string." })
      .trim()
      .min(2, "Proposed location must be at least 2 characters.")
      .max(150, "Proposed location must not exceed 150 characters."),
    proposedDistrict: z.enum(KeralaDistrict, {
      error: "Proposed district must be one of the 14 Kerala districts.",
    }),
    proposedContactEmail: z
      .string({ error: "Proposed contact email must be a string." })
      .trim()
      .email("Proposed contact email must be a valid email address.")
      .max(255, "Proposed contact email must not exceed 255 characters.")
      .transform((value) => value.toLowerCase())
      .nullable()
      .optional(),
    proposedContactPhone: z
      .string({ error: "Proposed contact phone must be a string." })
      .trim()
      .min(1, "Proposed contact phone must not be empty.")
      .max(20, "Proposed contact phone must not exceed 20 characters.")
      .regex(
        PHONE_NUMBER_PATTERN,
        "Proposed contact phone may contain only digits, +, spaces, hyphens, and parentheses.",
      )
      .refine((value) => /\d/.test(value), {
        message: "Proposed contact phone must contain at least one digit.",
      })
      .nullable()
      .optional(),
    proposedLogoKey: z
      .string({ error: "Proposed logo key must be a string." })
      .trim()
      .min(1, "Proposed logo key must not be empty.")
      .max(512, "Proposed logo key must not exceed 512 characters.")
      .optional(),
    proposedLogoUploadToken: z
      .string({ error: "Proposed logo upload token must be a string." })
      .trim()
      .min(1, "Proposed logo upload token must not be empty.")
      .max(2048, "Proposed logo upload token must not exceed 2048 characters.")
      .optional(),
    proposedCoverImageKey: z
      .string({ error: "Proposed cover image key must be a string." })
      .trim()
      .min(1, "Proposed cover image key must not be empty.")
      .max(512, "Proposed cover image key must not exceed 512 characters.")
      .optional(),
    proposedCoverImageUploadToken: z
      .string({ error: "Proposed cover image upload token must be a string." })
      .trim()
      .min(1, "Proposed cover image upload token must not be empty.")
      .max(
        2048,
        "Proposed cover image upload token must not exceed 2048 characters.",
      )
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Boolean(data.proposedLogoKey) !== Boolean(data.proposedLogoUploadToken)) {
      ctx.addIssue({
        code: "custom",
        path: [
          data.proposedLogoKey ? "proposedLogoUploadToken" : "proposedLogoKey",
        ],
        message:
          "proposedLogoKey and proposedLogoUploadToken must be provided together.",
      });
    }

    if (
      Boolean(data.proposedCoverImageKey) !==
      Boolean(data.proposedCoverImageUploadToken)
    ) {
      ctx.addIssue({
        code: "custom",
        path: [
          data.proposedCoverImageKey
            ? "proposedCoverImageUploadToken"
            : "proposedCoverImageKey",
        ],
        message:
          "proposedCoverImageKey and proposedCoverImageUploadToken must be provided together.",
      });
    }
  });

export class SubmitManagerApplicationRequestDto extends createZodDto(
  SubmitManagerApplicationRequestSchema,
) {}

export const AdminListManagerApplicationsQuerySchema = z
  .object({
    status: z
      .enum([
        ManagerApplicationStatus.PENDING,
        ManagerApplicationStatus.APPROVED,
        ManagerApplicationStatus.REJECTED,
      ])
      .default(ManagerApplicationStatus.PENDING),
    q: z
      .string({ error: "Search query must be a string." })
      .trim()
      .min(1, "Search query must not be empty.")
      .max(100, "Search query must not exceed 100 characters.")
      .optional(),
    page: parsePositiveIntegerQuery("Page", {
      min: 1,
      defaultValue: 1,
    }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export class AdminListManagerApplicationsQueryDto extends createZodDto(
  AdminListManagerApplicationsQuerySchema,
) {}

export const RejectManagerApplicationRequestSchema = z
  .object({
    rejectionReason: z
      .string({ error: "Rejection reason must be a string." })
      .trim()
      .min(1, "Rejection reason is required.")
      .max(1000, "Rejection reason must not exceed 1000 characters."),
  })
  .strict();

export class RejectManagerApplicationRequestDto extends createZodDto(
  RejectManagerApplicationRequestSchema,
) {}
