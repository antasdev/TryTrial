import { ClubInvitationStatus } from "../../../domain/enums/club-invitation-status.enum";
import { ClubJoinRequestStatus } from "../../../domain/enums/club-join-request-status.enum";
import { ClubMembershipRole } from "../../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../../domain/enums/club-membership-status.enum";
import {
  InitiateManagerTransferRequestSchema,
  InviteUserToClubRequestSchema,
  ListActiveClubMembersQuerySchema,
  ListClubInvitationsQuerySchema,
  ListClubJoinRequestsQuerySchema,
  ListClubMembershipHistoryQuerySchema,
  ListOwnJoinRequestsQuerySchema,
  ListOwnMembershipHistoryQuerySchema,
  RemoveClubMemberRequestSchema,
} from "./club-lifecycle-dtos";

describe("club-lifecycle-dtos", () => {
  const validUuid = "550E8400-E29B-41D4-A716-446655440000";

  it("validates, trims, and lowercases username and UUID request bodies strictly", () => {
    const inviteOk = InviteUserToClubRequestSchema.safeParse({
      username: "  Arjun_Nair07  ",
    });
    expect(inviteOk.success).toBe(true);
    if (inviteOk.success) {
      expect(inviteOk.data.username).toBe("arjun_nair07");
    }

    expect(
      InviteUserToClubRequestSchema.safeParse({
        username: "arjun_nair07",
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      InviteUserToClubRequestSchema.safeParse({
        invitedUserId: validUuid,
      }).success,
    ).toBe(false);

    expect(
      InviteUserToClubRequestSchema.safeParse({
        username: "ab",
      }).success,
    ).toBe(false);

    expect(
      InviteUserToClubRequestSchema.safeParse({
        username: "123456",
      }).success,
    ).toBe(false);

    expect(
      InviteUserToClubRequestSchema.safeParse({
        username: "@bad_name",
      }).success,
    ).toBe(false);

    const transferOk = InitiateManagerTransferRequestSchema.safeParse({
      newManagerId: validUuid,
    });
    expect(transferOk.success).toBe(true);
    if (transferOk.success) {
      expect(transferOk.data.newManagerId).toBe(validUuid.toLowerCase());
    }
  });

  it("validates pagination bounds, status defaults, and strict query parameters", () => {
    const invDefault = ListClubInvitationsQuerySchema.parse({});
    expect(invDefault).toEqual({ page: 1, limit: 20 });

    const invCustom = ListClubInvitationsQuerySchema.parse({
      status: ClubInvitationStatus.PENDING,
      page: "2",
      limit: "50",
    });
    expect(invCustom).toEqual({
      status: ClubInvitationStatus.PENDING,
      page: 2,
      limit: 50,
    });

    expect(
      ListClubInvitationsQuerySchema.safeParse({ limit: "51" }).success,
    ).toBe(false);
    expect(
      ListClubInvitationsQuerySchema.safeParse({ page: "0" }).success,
    ).toBe(false);
    expect(
      ListClubInvitationsQuerySchema.safeParse({ page: "1.5" }).success,
    ).toBe(false);
    expect(
      ListClubInvitationsQuerySchema.safeParse({ unknownField: "x" }).success,
    ).toBe(false);

    const joinOwn = ListOwnJoinRequestsQuerySchema.parse({
      status: ClubJoinRequestStatus.APPROVED,
    });
    expect(joinOwn).toEqual({
      status: ClubJoinRequestStatus.APPROVED,
      page: 1,
      limit: 20,
    });

    const joinClubDefault = ListClubJoinRequestsQuerySchema.parse({});
    expect(joinClubDefault).toEqual({
      status: ClubJoinRequestStatus.PENDING,
      page: 1,
      limit: 20,
    });

    const activeMembers = ListActiveClubMembersQuerySchema.parse({
      role: ClubMembershipRole.PLAYER,
      limit: 10,
    });
    expect(activeMembers).toEqual({
      role: ClubMembershipRole.PLAYER,
      page: 1,
      limit: 10,
    });

    const ownHistory = ListOwnMembershipHistoryQuerySchema.parse({});
    expect(ownHistory).toEqual({ page: 1, limit: 20 });

    const clubHistory = ListClubMembershipHistoryQuerySchema.parse({
      status: ClubMembershipStatus.REMOVED,
    });
    expect(clubHistory).toEqual({
      status: ClubMembershipStatus.REMOVED,
      page: 1,
      limit: 20,
    });
  });

  it("validates optional removalReason bounds and trims whitespace", () => {
    expect(RemoveClubMemberRequestSchema.parse({})).toEqual({});

    const parsed = RemoveClubMemberRequestSchema.parse({
      removalReason: "  Repeated missed sessions  ",
    });
    expect(parsed.removalReason).toBe("Repeated missed sessions");

    expect(
      RemoveClubMemberRequestSchema.safeParse({ removalReason: "   " }).success,
    ).toBe(false);
    expect(
      RemoveClubMemberRequestSchema.safeParse({
        removalReason: "a".repeat(501),
      }).success,
    ).toBe(false);
    expect(
      RemoveClubMemberRequestSchema.safeParse({
        removalReason: "Valid",
        unexpected: "bad",
      }).success,
    ).toBe(false);
  });
});
