import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import type { ClubMembershipRole } from "../../../domain/enums/club-membership-role.enum";
import {
  KERALA_DISTRICTS,
  type KeralaDistrict,
} from "../../../domain/enums/kerala-district.enum";
import { MAX_PG_INT32 } from "../../../domain/policies/player-profile.policy";

const KERALA_DISTRICT_ENUM_VALUES = KERALA_DISTRICTS as [
  KeralaDistrict,
  ...KeralaDistrict[],
];

function createUuidSchema(fieldLabel: string) {
  return z
    .string({ error: `${fieldLabel} must be a string.` })
    .trim()
    .pipe(z.uuid(`${fieldLabel} must be a valid UUID.`))
    .transform((value) => value.toLowerCase());
}

const ExperienceYearsSchema = z
  .number({ error: "Experience years must be a whole integer." })
  .int("Experience years must be a whole integer.")
  .min(0, "Experience years must be a non-negative integer.")
  .max(MAX_PG_INT32, "Experience years exceeds the allowed range.");

const DistrictSchema = z.enum(KERALA_DISTRICT_ENUM_VALUES, {
  error: "District must be one of the 14 approved Kerala districts.",
});

const InitialPlayerPositionItemSchema = z
  .object({
    positionId: createUuidSchema("Position ID"),
    isPrimary: z
      .boolean({ error: "isPrimary must be a boolean." })
      .optional()
      .default(false),
  })
  .strict();

export const CreatePlayerProfileRequestSchema = z
  .object({
    experienceYears: ExperienceYearsSchema.nullable().optional(),
    district: DistrictSchema.nullable().optional(),
    isDiscoverable: z
      .boolean({ error: "isDiscoverable must be a boolean." })
      .optional(),
    positions: z
      .array(InitialPlayerPositionItemSchema, {
        error: "Positions must be an array.",
      })
      .superRefine((items, ctx) => {
        const seenIds = new Set<string>();
        let primaryCount = 0;
        for (const item of items) {
          if (seenIds.has(item.positionId)) {
            ctx.addIssue({
              code: "custom",
              message: "Duplicate positionId values are not allowed.",
            });
            return;
          }
          seenIds.add(item.positionId);

          if (item.isPrimary) {
            primaryCount += 1;
            if (primaryCount > 1) {
              ctx.addIssue({
                code: "custom",
                message:
                  "At most one primary playing position may be specified.",
              });
              return;
            }
          }
        }
      })
      .optional(),
    skillIds: z
      .array(createUuidSchema("Skill ID"), {
        error: "Skill IDs must be an array.",
      })
      .superRefine((ids, ctx) => {
        const seen = new Set<string>();
        for (const id of ids) {
          if (seen.has(id)) {
            ctx.addIssue({
              code: "custom",
              message: "Duplicate skillIds entries are not allowed.",
            });
            return;
          }
          seen.add(id);
        }
      })
      .optional(),
  })
  .strict();

export class CreatePlayerProfileRequestDto extends createZodDto(
  CreatePlayerProfileRequestSchema,
) {}

export const UpdateOwnPlayerProfileRequestSchema = z
  .object({
    experienceYears: ExperienceYearsSchema.nullable().optional(),
    district: DistrictSchema.nullable().optional(),
    isDiscoverable: z
      .boolean({ error: "isDiscoverable must be a boolean." })
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.experienceYears !== undefined ||
      data.district !== undefined ||
      data.isDiscoverable !== undefined,
    {
      message: "At least one player profile field must be provided.",
    },
  );

export class UpdateOwnPlayerProfileRequestDto extends createZodDto(
  UpdateOwnPlayerProfileRequestSchema,
) {}

export const UpdatePlayerVisibilityRequestSchema = z
  .object({
    isDiscoverable: z.boolean({
      error: "isDiscoverable must be a boolean.",
    }),
  })
  .strict();

export class UpdatePlayerVisibilityRequestDto extends createZodDto(
  UpdatePlayerVisibilityRequestSchema,
) {}

export const AddPlayerPositionRequestSchema = z
  .object({
    positionId: createUuidSchema("Position ID"),
    isPrimary: z
      .boolean({ error: "isPrimary must be a boolean." })
      .optional()
      .default(false),
  })
  .strict();

export class AddPlayerPositionRequestDto extends createZodDto(
  AddPlayerPositionRequestSchema,
) {}

export const PositionIdParamsSchema = z
  .object({
    positionId: createUuidSchema("Position ID"),
  })
  .strict();

export class PositionIdParamsDto extends createZodDto(PositionIdParamsSchema) {}

export const AddPlayerSkillRequestSchema = z
  .object({
    skillId: createUuidSchema("Skill ID"),
  })
  .strict();

export class AddPlayerSkillRequestDto extends createZodDto(
  AddPlayerSkillRequestSchema,
) {}

export const SkillIdParamsSchema = z
  .object({
    skillId: createUuidSchema("Skill ID"),
  })
  .strict();

export class SkillIdParamsDto extends createZodDto(SkillIdParamsSchema) {}

export const PlayerUserIdParamsSchema = z
  .object({
    userId: createUuidSchema("User ID"),
  })
  .strict();

export class PlayerUserIdParamsDto extends createZodDto(
  PlayerUserIdParamsSchema,
) {}

function parseStrictIntegerQuery(
  fieldLabel: string,
  options: { min: number; max?: number; defaultValue?: number },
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

function parseUuidListQuery(fieldLabel: string) {
  const itemSchema = createUuidSchema(fieldLabel);
  return z.preprocess((value) => {
    if (value === undefined) {
      return undefined;
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        return [""];
      }
      return trimmed.split(",").map((part) => part.trim());
    }
    if (Array.isArray(value)) {
      const expanded: unknown[] = [];
      for (const entry of value) {
        if (typeof entry !== "string") {
          expanded.push(entry);
          continue;
        }
        const trimmed = entry.trim();
        if (trimmed.length === 0) {
          expanded.push("");
          continue;
        }
        expanded.push(...trimmed.split(",").map((part) => part.trim()));
      }
      return expanded;
    }
    return [value];
  }, z.array(itemSchema).min(1, `${fieldLabel} must contain at least one UUID.`).optional());
}

export const DiscoverPlayersQuerySchema = z
  .object({
    q: z
      .string({ error: "Search query must be a string." })
      .trim()
      .min(1, "Search query must not be empty.")
      .max(100, "Search query must not exceed 100 characters.")
      .optional(),
    positions: parseUuidListQuery("Position ID"),
    skills: parseUuidListQuery("Skill ID"),
    minExperience: parseStrictIntegerQuery("Minimum experience", {
      min: 0,
      max: MAX_PG_INT32,
    }).optional(),
    maxExperience: parseStrictIntegerQuery("Maximum experience", {
      min: 0,
      max: MAX_PG_INT32,
    }).optional(),
    district: DistrictSchema.optional(),
    clubId: createUuidSchema("Club ID").optional(),
    page: parseStrictIntegerQuery("Page", {
      min: 1,
      defaultValue: 1,
    }),
    limit: parseStrictIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.minExperience !== undefined &&
      data.maxExperience !== undefined &&
      data.minExperience > data.maxExperience
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["minExperience"],
        message: "minExperience must not exceed maxExperience.",
      });
    }
  });

export class DiscoverPlayersQueryDto extends createZodDto(
  DiscoverPlayersQuerySchema,
) {}

export interface PlayerPositionResponseDto {
  id: string;
  positionId: string;
  name: string;
  code: string;
  isPrimary: boolean;
}

export interface PlayerSkillResponseDto {
  id: string;
  skillId: string;
  name: string;
}

export interface PlayerCurrentClubResponseDto {
  clubId: string;
  clubName: string;
  role: ClubMembershipRole;
  joinedAt: string;
}

export interface PlayerProfileResponseDto {
  id: string;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  isDiscoverable: boolean;
  positions: PlayerPositionResponseDto[];
  skills: PlayerSkillResponseDto[];
  currentClub: PlayerCurrentClubResponseDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface PositionCatalogResponseDto {
  id: string;
  name: string;
  code: string;
}

export interface SkillCatalogResponseDto {
  id: string;
  name: string;
}

export interface PlayerVisibilityResponseDto {
  isDiscoverable: boolean;
}

export interface PublicPlayerProfileResponseDto {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  bio: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPositionResponseDto[];
  skills: PlayerSkillResponseDto[];
  currentClub: PlayerCurrentClubResponseDto | null;
  isDiscoverable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerDiscoveryItemResponseDto {
  userId: string;
  userName: string | null;
  displayName: string | null;
  profileImage: string | null;
  location: string | null;
  experienceYears: number | null;
  district: KeralaDistrict | null;
  positions: PlayerPositionResponseDto[];
  skills: PlayerSkillResponseDto[];
  currentClub: PlayerCurrentClubResponseDto | null;
}
