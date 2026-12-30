import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";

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

export const CreateClubRequestSchema = z
  .object({
    applicationId: z
      .string({ error: "applicationId must be a valid UUID." })
      .trim()
      .uuid("applicationId must be a valid UUID.")
      .transform((value) => value.toLowerCase()),
    name: z
      .string({ error: "Club name must be a string." })
      .trim()
      .min(2, "Club name must be at least 2 characters.")
      .max(150, "Club name must not exceed 150 characters."),
    description: optionalNullableText("Club description", 2000),
    location: z
      .string({ error: "Club location must be a string." })
      .trim()
      .min(2, "Club location must be at least 2 characters.")
      .max(150, "Club location must not exceed 150 characters."),
    district: z.enum(KeralaDistrict, {
      error: "District must be one of the 14 Kerala districts.",
    }),
    contactEmail: z
      .string({ error: "Contact email must be a string." })
      .trim()
      .email("Contact email must be a valid email address.")
      .max(255, "Contact email must not exceed 255 characters.")
      .transform((value) => value.toLowerCase())
      .nullable()
      .optional(),
    contactPhone: z
      .string({ error: "Contact phone must be a string." })
      .trim()
      .min(1, "Contact phone must not be empty.")
      .max(20, "Contact phone must not exceed 20 characters.")
      .regex(
        PHONE_NUMBER_PATTERN,
        "Contact phone may contain only digits, +, spaces, hyphens, and parentheses.",
      )
      .refine((value) => /\d/.test(value), {
        message: "Contact phone must contain at least one digit.",
      })
      .nullable()
      .optional(),
    logoKey: z
      .string({ error: "logoKey must be a string." })
      .trim()
      .min(1, "logoKey must not be empty.")
      .max(512, "logoKey must not exceed 512 characters.")
      .optional(),
    logoUploadToken: z
      .string({ error: "logoUploadToken must be a string." })
      .trim()
      .min(1, "logoUploadToken must not be empty.")
      .max(2048, "logoUploadToken must not exceed 2048 characters.")
      .optional(),
    coverImageKey: z
      .string({ error: "coverImageKey must be a string." })
      .trim()
      .min(1, "coverImageKey must not be empty.")
      .max(512, "coverImageKey must not exceed 512 characters.")
      .optional(),
    coverImageUploadToken: z
      .string({ error: "coverImageUploadToken must be a string." })
      .trim()
      .min(1, "coverImageUploadToken must not be empty.")
      .max(2048, "coverImageUploadToken must not exceed 2048 characters.")
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Boolean(data.logoKey) !== Boolean(data.logoUploadToken)) {
      ctx.addIssue({
        code: "custom",
        path: [data.logoKey ? "logoUploadToken" : "logoKey"],
        message: "logoKey and logoUploadToken must be provided together.",
      });
    }

    if (Boolean(data.coverImageKey) !== Boolean(data.coverImageUploadToken)) {
      ctx.addIssue({
        code: "custom",
        path: [
          data.coverImageKey ? "coverImageUploadToken" : "coverImageKey",
        ],
        message:
          "coverImageKey and coverImageUploadToken must be provided together.",
      });
    }
  });

export class CreateClubRequestDto extends createZodDto(
  CreateClubRequestSchema,
) {}

export const DiscoverClubsQuerySchema = z
  .object({
    q: z
      .string({ error: "Search query must be a string." })
      .trim()
      .min(1, "Search query must not be empty.")
      .max(100, "Search query must not exceed 100 characters.")
      .optional(),
    district: z
      .enum(KeralaDistrict, {
        error: "District must be one of the 14 Kerala districts.",
      })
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
    sortBy: z.enum(["name", "createdAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export class DiscoverClubsQueryDto extends createZodDto(
  DiscoverClubsQuerySchema,
) {}

export const UpdateClubRequestSchema = z
  .object({
    description: optionalNullableText("Club description", 2000),
    location: z
      .string({ error: "Club location must be a string." })
      .trim()
      .min(2, "Club location must be at least 2 characters.")
      .max(150, "Club location must not exceed 150 characters.")
      .optional(),
    contactEmail: z
      .string({ error: "Contact email must be a string." })
      .trim()
      .email("Contact email must be a valid email address.")
      .max(255, "Contact email must not exceed 255 characters.")
      .transform((value) => value.toLowerCase())
      .nullable()
      .optional(),
    contactPhone: z
      .string({ error: "Contact phone must be a string." })
      .trim()
      .min(1, "Contact phone must not be empty.")
      .max(20, "Contact phone must not exceed 20 characters.")
      .regex(
        PHONE_NUMBER_PATTERN,
        "Contact phone may contain only digits, +, spaces, hyphens, and parentheses.",
      )
      .refine((value) => /\d/.test(value), {
        message: "Contact phone must contain at least one digit.",
      })
      .nullable()
      .optional(),
    logoKey: z
      .string({ error: "logoKey must be a string." })
      .trim()
      .min(1, "logoKey must not be empty.")
      .max(512, "logoKey must not exceed 512 characters.")
      .nullable()
      .optional(),
    logoUploadToken: z
      .string({ error: "logoUploadToken must be a string." })
      .trim()
      .min(1, "logoUploadToken must not be empty.")
      .max(2048, "logoUploadToken must not exceed 2048 characters.")
      .optional(),
    coverImageKey: z
      .string({ error: "coverImageKey must be a string." })
      .trim()
      .min(1, "coverImageKey must not be empty.")
      .max(512, "coverImageKey must not exceed 512 characters.")
      .nullable()
      .optional(),
    coverImageUploadToken: z
      .string({ error: "coverImageUploadToken must be a string." })
      .trim()
      .min(1, "coverImageUploadToken must not be empty.")
      .max(2048, "coverImageUploadToken must not exceed 2048 characters.")
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasLogoKeyString = typeof data.logoKey === "string";
    const hasLogoToken = data.logoUploadToken !== undefined;
    if (hasLogoKeyString && !hasLogoToken) {
      ctx.addIssue({
        code: "custom",
        path: ["logoUploadToken"],
        message: "logoUploadToken is required when setting logoKey.",
      });
    }
    if (hasLogoToken && !hasLogoKeyString) {
      ctx.addIssue({
        code: "custom",
        path: ["logoKey"],
        message: "logoKey is required when providing logoUploadToken.",
      });
    }

    const hasCoverKeyString = typeof data.coverImageKey === "string";
    const hasCoverToken = data.coverImageUploadToken !== undefined;
    if (hasCoverKeyString && !hasCoverToken) {
      ctx.addIssue({
        code: "custom",
        path: ["coverImageUploadToken"],
        message:
          "coverImageUploadToken is required when setting coverImageKey.",
      });
    }
    if (hasCoverToken && !hasCoverKeyString) {
      ctx.addIssue({
        code: "custom",
        path: ["coverImageKey"],
        message:
          "coverImageKey is required when providing coverImageUploadToken.",
      });
    }

    const hasAtLeastOneUpdate =
      data.description !== undefined ||
      data.location !== undefined ||
      data.contactEmail !== undefined ||
      data.contactPhone !== undefined ||
      data.logoKey !== undefined ||
      data.coverImageKey !== undefined;

    if (!hasAtLeastOneUpdate) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "At least one updatable field must be provided.",
      });
    }
  });

export class UpdateClubRequestDto extends createZodDto(
  UpdateClubRequestSchema,
) {}
