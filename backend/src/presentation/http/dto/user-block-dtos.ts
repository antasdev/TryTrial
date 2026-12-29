import { createZodDto } from "nestjs-zod";
import { z } from "zod";

const NormalizedUuidSchema = z
  .string({ error: "Blocked user ID must be a string." })
  .trim()
  .pipe(z.uuid("Blocked user ID must be a valid UUID."))
  .transform((value) => value.toLowerCase());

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

export const BlockUserRequestSchema = z
  .object({
    blockedUserId: NormalizedUuidSchema,
  })
  .strict();

export class BlockUserRequestDto extends createZodDto(
  BlockUserRequestSchema,
) {}

export const BlockedUserIdParamsSchema = z
  .object({
    blockedUserId: NormalizedUuidSchema,
  })
  .strict();

export class BlockedUserIdParamsDto extends createZodDto(
  BlockedUserIdParamsSchema,
) {}

export const ListBlockedUsersQuerySchema = z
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
  })
  .strict();

export class ListBlockedUsersQueryDto extends createZodDto(
  ListBlockedUsersQuerySchema,
) {}

export interface BlockUserResponseDto {
  id: string;
  blockedUserId: string;
  blockedAt: string;
}

export interface UnblockUserResponseDto {
  unblockedUserId: string;
  unblocked: true;
}

export interface BlockedUserItemResponseDto {
  blockId: string;
  blockedUserId: string;
  userName: string | null;
  displayName: string | null;
  profileImageUrl: string | null;
  blockedAt: string;
}
