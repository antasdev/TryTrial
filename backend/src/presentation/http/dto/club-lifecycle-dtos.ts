import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { ClubInvitationStatus } from "../../../domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../../domain/enums/club-join-request-status.enum";
import { ClubMembershipRole } from "../../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../../domain/enums/club-membership-status.enum";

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

const strictUuidField = (label: string) =>
  z
    .string({ error: `${label} must be a valid UUID.` })
    .trim()
    .uuid(`${label} must be a valid UUID.`)
    .transform((value) => value.toLowerCase());

export const InviteUserToClubRequestSchema = z
  .object({
    username: z
      .string({ error: "Username is required." })
      .trim()
      .toLowerCase()
      .min(1, "Username is required.")
      .min(3, "Username must be at least 3 characters long.")
      .max(50, "Username must not exceed 50 characters.")
      .regex(
        /^[a-z0-9_]+$/,
        "Username may contain only letters, numbers, and underscores.",
      )
      .regex(/[a-z]/, "Username must contain at least one letter."),
  })
  .strict();

export class InviteUserToClubRequestDto extends createZodDto(
  InviteUserToClubRequestSchema,
) {}

export const ListClubInvitationsQuerySchema = z
  .object({
    status: z
      .enum([
        ClubInvitationStatus.PENDING,
        ClubInvitationStatus.ACCEPTED,
        ClubInvitationStatus.DECLINED,
        ClubInvitationStatus.CANCELLED,
        ClubInvitationStatus.EXPIRED,
      ])
      .optional(),
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListClubInvitationsQueryDto extends createZodDto(
  ListClubInvitationsQuerySchema,
) {}

export const ListOwnJoinRequestsQuerySchema = z
  .object({
    status: z
      .enum([
        ClubJoinRequestStatus.PENDING,
        ClubJoinRequestStatus.APPROVED,
        ClubJoinRequestStatus.REJECTED,
        ClubJoinRequestStatus.CANCELLED,
      ])
      .optional(),
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListOwnJoinRequestsQueryDto extends createZodDto(
  ListOwnJoinRequestsQuerySchema,
) {}

export const ListClubJoinRequestsQuerySchema = z
  .object({
    status: z
      .enum([
        ClubJoinRequestStatus.PENDING,
        ClubJoinRequestStatus.APPROVED,
        ClubJoinRequestStatus.REJECTED,
        ClubJoinRequestStatus.CANCELLED,
      ])
      .default(ClubJoinRequestStatus.PENDING),
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListClubJoinRequestsQueryDto extends createZodDto(
  ListClubJoinRequestsQuerySchema,
) {}

export const ListActiveClubMembersQuerySchema = z
  .object({
    role: z
      .enum([ClubMembershipRole.MANAGER, ClubMembershipRole.PLAYER])
      .optional(),
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListActiveClubMembersQueryDto extends createZodDto(
  ListActiveClubMembersQuerySchema,
) {}

export const ListOwnMembershipHistoryQuerySchema = z
  .object({
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListOwnMembershipHistoryQueryDto extends createZodDto(
  ListOwnMembershipHistoryQuerySchema,
) {}

export const ListClubMembershipHistoryQuerySchema = z
  .object({
    status: z
      .enum([
        ClubMembershipStatus.ACTIVE,
        ClubMembershipStatus.LEFT,
        ClubMembershipStatus.REMOVED,
      ])
      .optional(),
    page: parsePositiveIntegerQuery("Page", { min: 1, defaultValue: 1 }),
    limit: parsePositiveIntegerQuery("Limit", {
      min: 1,
      max: 50,
      defaultValue: 20,
    }),
  })
  .strict();

export class ListClubMembershipHistoryQueryDto extends createZodDto(
  ListClubMembershipHistoryQuerySchema,
) {}

export const RemoveClubMemberRequestSchema = z
  .object({
    removalReason: z
      .string({ error: "Removal reason must be a string." })
      .trim()
      .min(1, "Removal reason must not be empty.")
      .max(500, "Removal reason must not exceed 500 characters.")
      .optional(),
  })
  .strict();

export class RemoveClubMemberRequestDto extends createZodDto(
  RemoveClubMemberRequestSchema,
) {}

export const InitiateManagerTransferRequestSchema = z
  .object({
    newManagerId: strictUuidField("newManagerId"),
  })
  .strict();

export class InitiateManagerTransferRequestDto extends createZodDto(
  InitiateManagerTransferRequestSchema,
) {}
