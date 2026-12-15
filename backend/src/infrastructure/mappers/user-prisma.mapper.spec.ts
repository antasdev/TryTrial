import {
  AccountStatus as PrismaAccountStatus,
  User as PrismaUserModel,
  UserProfile as PrismaUserProfileModel,
  UserRole as PrismaUserRole,
} from "../../../generated/prisma/client";
import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import { UserPrismaMapper } from "./user-prisma.mapper";

describe("UserPrismaMapper", () => {
  const createdAt = new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = new Date("2026-12-14T09:30:00.000Z");
  const emailVerifiedAt = new Date("2026-12-10T08:05:00.000Z");
  const lastSeenAt = new Date("2026-12-14T09:20:00.000Z");
  const dateOfBirth = new Date("2001-05-14T00:00:00.000Z");

  const baseProfile: PrismaUserProfileModel = {
    id: "profile-uuid-1",
    userId: "user-uuid-1",
    userName: "rahul_kerala",
    displayName: "Rahul Menon",
    phoneNo: "+919876543210",
    dateOfBirth,
    profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
    bio: "Midfielder from Kochi",
    location: "Ernakulam, Kerala",
    showOnlineStatus: true,
    lastSeenAt,
    createdAt,
    updatedAt,
  };

  const baseUser: PrismaUserModel = {
    id: "user-uuid-1",
    email: "rahul@example.com",
    passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$secret$hash",
    role: PrismaUserRole.USER,
    status: PrismaAccountStatus.ACTIVE,
    emailVerifiedAt,
    blockedAt: null,
    blockedBy: "admin-uuid-9",
    erasureRequestedAt: null,
    erasureScheduledAt: null,
    erasureCancelledAt: null,
    erasureCompletedAt: null,
    createdAt,
    updatedAt,
  };

  it("maps Prisma User with nested profile to UserEntity while excluding sensitive persistence fields", () => {
    const entity = UserPrismaMapper.toEntity({
      ...baseUser,
      profile: baseProfile,
    });

    expect(entity).toEqual({
      id: "user-uuid-1",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
      blockedAt: null,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
      createdAt,
      updatedAt,
      profile: {
        id: "profile-uuid-1",
        userId: "user-uuid-1",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        phoneNo: "+919876543210",
        dateOfBirth,
        profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
        bio: "Midfielder from Kochi",
        location: "Ernakulam, Kerala",
        showOnlineStatus: true,
        lastSeenAt,
        createdAt,
        updatedAt,
      },
    });
    expect("passwordHash" in entity).toBe(false);
    expect("blockedBy" in entity).toBe(false);
  });

  it("handles nullable dates, optional omitted profile, and null profile in toEntity()", () => {
    const erasureRequestedAt = new Date("2026-12-12T10:00:00.000Z");
    const erasureScheduledAt = new Date("2027-01-11T10:00:00.000Z");

    const withoutProfileField = UserPrismaMapper.toEntity({
      ...baseUser,
      role: PrismaUserRole.ADMIN,
      status: PrismaAccountStatus.INACTIVE,
      emailVerifiedAt: null,
      erasureRequestedAt,
      erasureScheduledAt,
    });

    expect(withoutProfileField.role).toBe(UserRole.ADMIN);
    expect(withoutProfileField.status).toBe(AccountStatus.INACTIVE);
    expect(withoutProfileField.emailVerifiedAt).toBeNull();
    expect(withoutProfileField.erasureRequestedAt).toBe(erasureRequestedAt);
    expect(withoutProfileField.erasureScheduledAt).toBe(erasureScheduledAt);
    expect("profile" in withoutProfileField).toBe(false);

    const withNullProfile = UserPrismaMapper.toEntity({
      ...baseUser,
      profile: null,
    });
    expect(withNullProfile.profile).toBeNull();
  });

  it("maps Prisma UserProfile with nullable optional fields to UserProfileEntity", () => {
    const profileEntity = UserPrismaMapper.toProfileEntity({
      id: "profile-uuid-2",
      userId: "user-uuid-2",
      userName: "arjun_fc",
      displayName: "Arjun Nair",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
      createdAt,
      updatedAt,
    });

    expect(profileEntity).toEqual({
      id: "profile-uuid-2",
      userId: "user-uuid-2",
      userName: "arjun_fc",
      displayName: "Arjun Nair",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
      createdAt,
      updatedAt,
    });
  });

  it("maps Prisma UserRole and AccountStatus enums accurately", () => {
    expect(UserPrismaMapper.toRole(PrismaUserRole.USER)).toBe(UserRole.USER);
    expect(UserPrismaMapper.toRole(PrismaUserRole.ADMIN)).toBe(UserRole.ADMIN);

    expect(
      UserPrismaMapper.toAccountStatus(
        PrismaAccountStatus.PENDING_VERIFICATION,
      ),
    ).toBe(AccountStatus.PENDING_VERIFICATION);
    expect(UserPrismaMapper.toAccountStatus(PrismaAccountStatus.ACTIVE)).toBe(
      AccountStatus.ACTIVE,
    );
    expect(UserPrismaMapper.toAccountStatus(PrismaAccountStatus.INACTIVE)).toBe(
      AccountStatus.INACTIVE,
    );
    expect(UserPrismaMapper.toAccountStatus(PrismaAccountStatus.BLOCKED)).toBe(
      AccountStatus.BLOCKED,
    );
  });

  it("maps purpose-built repository projections without full entity construction", () => {
    const pending = UserPrismaMapper.toCreatedPendingUser(
      {
        id: "user-uuid-3",
        email: "new@example.com",
        role: PrismaUserRole.USER,
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        profile: null,
      },
      { userName: "fallback_user", displayName: "Fallback Name" },
    );

    expect(pending).toEqual({
      userId: "user-uuid-3",
      email: "new@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      userName: "fallback_user",
      displayName: "Fallback Name",
    });

    const verificationWithoutProfile =
      UserPrismaMapper.toVerificationUserRecord({
        id: "user-uuid-3",
        email: "new@example.com",
        status: PrismaAccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
      });
    expect(verificationWithoutProfile).toEqual({
      userId: "user-uuid-3",
      email: "new@example.com",
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
    });
    expect("displayName" in verificationWithoutProfile).toBe(false);

    const verificationWithProfile = UserPrismaMapper.toVerificationUserRecord({
      id: "user-uuid-3",
      email: "new@example.com",
      status: PrismaAccountStatus.ACTIVE,
      emailVerifiedAt,
      profile: { displayName: "Rahul Menon" },
    });
    expect(verificationWithProfile.displayName).toBe("Rahul Menon");

    expect(
      UserPrismaMapper.toLoginUserRecord({
        ...baseUser,
        profile: null,
      }),
    ).toBeNull();
    expect(
      UserPrismaMapper.toLoginUserRecord({
        ...baseUser,
        profile: { userName: "rahul_kerala", displayName: "Rahul Menon" },
      }),
    ).toEqual({
      userId: "user-uuid-1",
      email: "rahul@example.com",
      passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$secret$hash",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCompletedAt: null,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
  });
});
