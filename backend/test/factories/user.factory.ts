import { randomUUID } from "node:crypto";
import type {
  UserEntity,
  UserProfileEntity,
} from "../../src/domain/entities/user.entity";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { Argon2PasswordHasher } from "../../src/infrastructure/security/argon2-password-hasher";

export const DEFAULT_TEST_USER_ID = "550e8400-e29b-41d4-a716-446655440000";
export const DEFAULT_TEST_PASSWORD = "StrongPassword!123";

export interface InMemoryStoredUser extends UserEntity {
  passwordHash: string | null;
  blockedBy: string | null;
  linkedGoogleSub: string | null;
  profile: UserProfileEntity | null;
}

export interface BuildStoredUserOverrides
  extends Partial<Omit<InMemoryStoredUser, "profile">> {
  userName?: string;
  displayName?: string;
  profile?: Partial<UserProfileEntity> | null;
}

const passwordHasher = new Argon2PasswordHasher();
const cachedPasswordHashes = new Map<string, Promise<string>>();

export function hashTestPassword(
  password: string = DEFAULT_TEST_PASSWORD,
): Promise<string> {
  const existing = cachedPasswordHashes.get(password);
  if (existing) {
    return existing;
  }

  const hashPromise = passwordHasher.hash(password);
  cachedPasswordHashes.set(password, hashPromise);
  return hashPromise;
}

export function buildUserProfile(
  userId: string = DEFAULT_TEST_USER_ID,
  overrides: Partial<UserProfileEntity> = {},
): UserProfileEntity {
  const createdAt = overrides.createdAt ?? new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = overrides.updatedAt ?? new Date("2026-12-14T09:30:00.000Z");

  return {
    id: overrides.id ?? "profile-uuid-1",
    userId,
    userName: overrides.userName ?? "rahul_kerala",
    displayName: overrides.displayName ?? "Rahul Menon",
    phoneNo: overrides.phoneNo !== undefined ? overrides.phoneNo : "+919876543210",
    dateOfBirth:
      overrides.dateOfBirth !== undefined
        ? overrides.dateOfBirth
        : new Date("2001-05-14T00:00:00.000Z"),
    profileImage:
      overrides.profileImage !== undefined
        ? overrides.profileImage
        : "https://cdn.example.com/public/profiles/uuid.webp",
    bio: overrides.bio !== undefined ? overrides.bio : "Midfielder",
    location:
      overrides.location !== undefined ? overrides.location : "Kochi, Kerala",
    showOnlineStatus: overrides.showOnlineStatus ?? true,
    lastSeenAt:
      overrides.lastSeenAt !== undefined
        ? overrides.lastSeenAt
        : new Date("2026-12-14T09:25:00.000Z"),
    createdAt,
    updatedAt,
  };
}

export function buildStoredUser(
  overrides: BuildStoredUserOverrides = {},
): InMemoryStoredUser {
  const id = overrides.id ?? randomUUID();
  const createdAt = overrides.createdAt ?? new Date("2026-12-10T08:00:00.000Z");
  const updatedAt = overrides.updatedAt ?? new Date("2026-12-14T09:30:00.000Z");
  const status = overrides.status ?? AccountStatus.ACTIVE;

  let profile: UserProfileEntity | null;
  if (overrides.profile === null) {
    profile = null;
  } else {
    profile = buildUserProfile(id, {
      ...(overrides.userName !== undefined
        ? { userName: overrides.userName }
        : {}),
      ...(overrides.displayName !== undefined
        ? { displayName: overrides.displayName }
        : {}),
      ...overrides.profile,
    });
  }

  return {
    id,
    email: overrides.email ?? "player@example.com",
    passwordHash:
      overrides.passwordHash !== undefined ? overrides.passwordHash : null,
    role: overrides.role ?? UserRole.USER,
    status,
    emailVerifiedAt:
      overrides.emailVerifiedAt !== undefined
        ? overrides.emailVerifiedAt
        : status === AccountStatus.ACTIVE
          ? new Date("2026-12-10T08:05:00.000Z")
          : null,
    blockedAt: overrides.blockedAt ?? null,
    blockedBy: overrides.blockedBy ?? null,
    erasureRequestedAt: overrides.erasureRequestedAt ?? null,
    erasureScheduledAt: overrides.erasureScheduledAt ?? null,
    erasureCancelledAt: overrides.erasureCancelledAt ?? null,
    erasureCompletedAt: overrides.erasureCompletedAt ?? null,
    createdAt,
    updatedAt,
    linkedGoogleSub: overrides.linkedGoogleSub ?? null,
    profile,
  };
}
