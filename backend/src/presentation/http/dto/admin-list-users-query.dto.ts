import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";

function parseStrictPositiveIntegerQuery(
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

export const AdminListUsersQuerySchema = z
  .object({
    page: parseStrictPositiveIntegerQuery("Page", {
      min: 1,
      defaultValue: 1,
    }),
    limit: parseStrictPositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
    role: z.enum([UserRole.USER, UserRole.ADMIN]).optional(),
    status: z
      .enum([
        AccountStatus.PENDING_VERIFICATION,
        AccountStatus.ACTIVE,
        AccountStatus.INACTIVE,
        AccountStatus.BLOCKED,
      ])
      .optional(),
    q: z
      .string({ error: "Search query must be a string." })
      .trim()
      .max(100, "Search query must not exceed 100 characters.")
      .optional(),
    sortBy: z.enum(["createdAt", "status", "role"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export class AdminListUsersQueryDto extends createZodDto(
  AdminListUsersQuerySchema,
) {}
