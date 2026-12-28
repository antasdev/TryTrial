 import type {
  UserEntity,
  UserProfileEntity,
} from "../../../domain/entities/user.entity";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { UserResponseMapper } from "./user-response.mapper";

describe("UserResponseMapper", () => {
  const createdAt = new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = new Date("2026-12-14T09:30:00.000Z");
  const emailVerifiedAt = new Date("2026-12-10T08:05:00.000Z");
  const lastSeenAt = new Date("2026-12-14T09:20:00.000Z");
  const dateOfBirth = new Date("2001-05-14T00:00:00.000Z");

  const profileEntity: UserProfileEntity = {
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

  it("maps UserEntity with profile to sanitized UserResponseDto and serializes dates", () => {
    const entity: UserEntity = {
      id: "user-uuid-1",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
      blockedAt: new Date("2026-12-11T00:00:00.000Z"),
      erasureRequestedAt: new Date("2026-12-12T00:00:00.000Z"),
      erasureScheduledAt: new Date("2027-01-11T00:00:00.000Z"),
      erasureCancelledAt: null,
      erasureCompletedAt: null,
      createdAt,
      updatedAt,
      profile: profileEntity,
    };

    const response = UserResponseMapper.toResponse(entity);

    expect(response).toEqual({
      id: "user-uuid-1",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-10T08:05:00.000Z",
      createdAt: "2026-12-10T08:00:00.000Z",
      profile: {
        id: "profile-uuid-1",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
        bio: "Midfielder from Kochi",
        location: "Ernakulam, Kerala",
        showOnlineStatus: true,
        lastSeenAt: "2026-12-14T09:20:00.000Z",
      },
    });
    expect("blockedAt" in response).toBe(false);
    expect("erasureRequestedAt" in response).toBe(false);
    expect("erasureScheduledAt" in response).toBe(false);
    expect("updatedAt" in response).toBe(false);
    expect(response.profile && "phoneNo" in response.profile).toBe(false);
    expect(response.profile && "dateOfBirth" in response.profile).toBe(false);
    expect(response.profile && "userId" in response.profile).toBe(false);
  });

  it("handles nullable dates and missing/null profile safely", () => {
    const response = UserResponseMapper.toResponse({
      id: "user-uuid-2",
      email: "pending@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      blockedAt: null,
      erasureRequestedAt: null,
      erasureScheduledAt: null,
      erasureCancelledAt: null,
      erasureCompletedAt: null,
      createdAt,
      updatedAt,
      profile: null,
    });

    expect(response).toEqual({
      id: "user-uuid-2",
      email: "pending@example.com",
      role: UserRole.USER,
      status: AccountStatus.PENDING_VERIFICATION,
      emailVerifiedAt: null,
      createdAt: "2026-12-10T08:00:00.000Z",
      profile: null,
    });

    const profileResponse = UserResponseMapper.toProfileResponse({
      ...profileEntity,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
    });
    expect(profileResponse.lastSeenAt).toBeNull();
    expect(profileResponse.profileImage).toBeNull();
  });

  it("never leaks unexpected runtime properties such as passwordHash", () => {
    const entityWithUnexpectedField = {
      id: "user-uuid-3",
      email: "safe@example.com",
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
      passwordHash: "$argon2id$must-not-leak",
    } as UserEntity;

    const response = UserResponseMapper.toResponse(entityWithUnexpectedField);

    expect("passwordHash" in response).toBe(false);
  });

  it("maps UserEntity to CurrentUserResponseDto with profileImageUrl, omitting lastSeenAt and sensitive fields", () => {
    const withProfile = UserResponseMapper.toCurrentUserResponse({
      id: "user-uuid-1",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt,
      blockedAt: new Date("2026-12-11T00:00:00.000Z"),
      erasureRequestedAt: new Date("2026-12-12T00:00:00.000Z"),
      erasureScheduledAt: new Date("2027-01-11T00:00:00.000Z"),
      erasureCancelledAt: null,
      erasureCompletedAt: null,
      createdAt,
      updatedAt,
      profile: {
        ...profileEntity,
        showOnlineStatus: false,
      },
    });

    expect(withProfile).toEqual({
      id: "user-uuid-1",
      email: "rahul@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-10T08:05:00.000Z",
      profile: {
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        profileImageUrl: "https://cdn.trytrial.app/avatars/rahul.png",
        location: "Ernakulam, Kerala",
        showOnlineStatus: false,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });
    expect(withProfile.profile && "lastSeenAt" in withProfile.profile).toBe(
      false,
    );
    expect(withProfile.profile && "profileImage" in withProfile.profile).toBe(
      false,
    );
    expect("blockedAt" in withProfile).toBe(false);
    expect("erasureRequestedAt" in withProfile).toBe(false);

    const withoutProfile = UserResponseMapper.toCurrentUserResponse({
      id: "user-uuid-2",
      email: "minimal@example.com",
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
      profile: null,
    });
    expect(withoutProfile.profile).toBeNull();
  });

  it("masks lastSeenAt in toProfileResponse when maskLastSeenWhenHidden=true and showOnlineStatus=false", () => {
    const hidden = UserResponseMapper.toProfileResponse(
      { ...profileEntity, showOnlineStatus: false },
      { maskLastSeenWhenHidden: true },
    );
    expect(hidden.lastSeenAt).toBeNull();

    const visible = UserResponseMapper.toProfileResponse(
      { ...profileEntity, showOnlineStatus: true },
      { maskLastSeenWhenHidden: true },
    );
    expect(visible.lastSeenAt).toBe("2026-12-14T09:20:00.000Z");
  });

  it("maps own UserProfileEntity via toOwnProfileResponse with YYYY-MM-DD dateOfBirth, nullable fields, and without internal/sensitive fields", () => {
    const full = UserResponseMapper.toOwnProfileResponse(profileEntity);

    expect(full).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: "+919876543210",
      dateOfBirth: "2001-05-14",
      profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
      bio: "Midfielder from Kochi",
      location: "Ernakulam, Kerala",
      showOnlineStatus: true,
      lastSeenAt: "2026-12-14T09:20:00.000Z",
    });
    expect("userId" in full).toBe(false);
    expect("createdAt" in full).toBe(false);
    expect("updatedAt" in full).toBe(false);
    expect("passwordHash" in full).toBe(false);

    const nullableOwn = UserResponseMapper.toOwnProfileResponse({
      ...profileEntity,
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
    });
    expect(nullableOwn).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
    });

    // Public profile mapper continues to exclude private fields
    const publicProfile = UserResponseMapper.toProfileResponse(profileEntity);
    expect("phoneNo" in publicProfile).toBe(false);
    expect("dateOfBirth" in publicProfile).toBe(false);
  });

  it("resolves stored S3 object keys against STORAGE_PUBLIC_BASE_URL, preserves legacy HTTPS URLs, and hides private keys", () => {
    const keyProfile = {
      ...profileEntity,
      profileImage: "public/users/user-uuid-1/avatar.webp",
    };

    expect(
      UserResponseMapper.toOwnProfileResponse(
        keyProfile,
        "https://trytrial-dev-public.s3.us-east-1.amazonaws.com/",
      ).profileImage,
    ).toBe(
      "https://trytrial-dev-public.s3.us-east-1.amazonaws.com/public/users/user-uuid-1/avatar.webp",
    );

    expect(
      UserResponseMapper.toCurrentUserResponse(
        {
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
          profile: keyProfile,
        },
        "https://cdn.trytrial.dev",
      ).profile?.profileImageUrl,
    ).toBe("https://cdn.trytrial.dev/public/users/user-uuid-1/avatar.webp");

    expect(
      UserResponseMapper.toOwnProfileResponse(
        profileEntity,
        "https://cdn.trytrial.dev",
      ).profileImage,
    ).toBe("https://cdn.trytrial.app/avatars/rahul.png");

    expect(
      UserResponseMapper.toOwnProfileResponse(
        {
          ...profileEntity,
          profileImage: "PRIVATE/manager-proofs/secret.pdf",
        },
        "https://cdn.trytrial.dev",
      ).profileImage,
    ).toBeNull();

    expect(
      UserResponseMapper.toOwnProfileResponse(
        {
          ...profileEntity,
          profileImage: "Staging/users/user-uuid-1/tmp.jpg",
        },
        "https://cdn.trytrial.dev",
      ).profileImage,
    ).toBeNull();
  });
});
