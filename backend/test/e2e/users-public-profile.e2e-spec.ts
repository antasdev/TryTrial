import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { UserProfileResponseDto } from "../../src/presentation/http/mappers/user-response.mapper";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface PublicProfileSuccessBody {
  success: true;
  data: UserProfileResponseDto;
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface ErrorResponseBody {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("GET /api/v1/users/:userId/profile (e2e)", () => {
  const requesterId = DEFAULT_TEST_USER_ID;
  const targetId = "550e8400-e29b-41d4-a716-446655440001";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let userBlockRepository: InMemoryUserBlockRepository;
  let requester: InMemoryStoredUser;
  let target: InMemoryStoredUser;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    userBlockRepository = ctx.userBlockRepository;

    requester = userRepository.seed(
      buildStoredUser({
        id: requesterId,
        email: "requester@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        userName: "requester_user",
        displayName: "Requester User",
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );

    target = userRepository.seed(
      buildStoredUser({
        id: targetId,
        email: "target-private@example.com",
        passwordHash: "$argon2id$secret-hash",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        blockedAt: new Date("2026-12-09T00:00:00.000Z"),
        profile: {
          id: "profile-uuid-target",
          userId: targetId,
          userName: "arjun_mid",
          displayName: "Arjun Midfielder",
          phoneNo: "+919876543299",
          dateOfBirth: new Date("2000-03-10T00:00:00.000Z"),
          profileImage: "public/users/target/avatar.webp",
          bio: "Box-to-box midfielder",
          location: "Kochi, Kerala",
          showOnlineStatus: true,
          lastSeenAt: new Date("2026-12-28T11:30:00.000Z"),
        },
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("rejects unauthenticated requests with 401 and non-ACTIVE callers with 403", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/users/${targetId}/profile`)
      .expect(401);

    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });
    requester.status = AccountStatus.INACTIVE;

    await request(app.getHttpServer())
      .get(`/api/v1/users/${targetId}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
  });

  it("returns sanitized public profile fields without exposing private or PlayerProfile data", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    const res = await request(app.getHttpServer())
      .get(`/api/v1/users/${targetId}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Request-Id", "req-public-profile-1")
      .expect(200);

    const body = res.body as PublicProfileSuccessBody;
    expect(body.success).toBe(true);
    expect(body.meta.requestId).toBe("req-public-profile-1");
    expect(body.data).toEqual({
      id: "profile-uuid-target",
      userName: "arjun_mid",
      displayName: "Arjun Midfielder",
      profileImage:
        "https://trytrial-test-public.s3.us-east-1.amazonaws.com/public/users/target/avatar.webp",
      bio: "Box-to-box midfielder",
      location: "Kochi, Kerala",
      showOnlineStatus: true,
      lastSeenAt: "2026-12-28T11:30:00.000Z",
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("target-private@example.com");
    expect(serialized).not.toContain("+919876543299");
    expect(serialized).not.toContain("2000-03-10");
    expect(serialized).not.toContain("$argon2id$secret-hash");
    expect(serialized).not.toContain("blockedAt");
    expect(serialized).not.toContain("experienceYears");
    expect(serialized).not.toContain("isDiscoverable");
  });

  it("masks lastSeenAt when showOnlineStatus is false and allows viewing own public profile via :userId", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    if (target.profile) {
      target.profile.showOnlineStatus = false;
    }

    const res = await request(app.getHttpServer())
      .get(`/api/v1/users/${targetId}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const body = res.body as PublicProfileSuccessBody;
    expect(body.data.showOnlineStatus).toBe(false);
    expect(body.data.lastSeenAt).toBeNull();

    const selfPublicRes = await request(app.getHttpServer())
      .get(`/api/v1/users/${requesterId}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect((selfPublicRes.body as PublicProfileSuccessBody).data.userName).toBe(
      "requester_user",
    );
  });

  it("returns 400 VALIDATION_ERROR for invalid UUID path param", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    const res = await request(app.getHttpServer())
      .get("/api/v1/users/not-a-valid-uuid/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(400);

    expect((res.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("returns uniform 404 USER_NOT_FOUND for nonexistent, inactive, suspended, and pending targets", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    const inactive = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440010",
        email: "inactive-pub@example.com",
        status: AccountStatus.INACTIVE,
        userName: "inactive_pub",
      }),
    );
    const suspended = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440011",
        email: "suspended-pub@example.com",
        status: AccountStatus.BLOCKED,
        userName: "suspended_pub",
      }),
    );
    const pending = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440012",
        email: "pending-pub@example.com",
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        userName: "pending_pub",
      }),
    );

    for (const id of [
      "550e8400-e29b-41d4-a716-446655440099",
      inactive.id,
      suspended.id,
      pending.id,
    ]) {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/users/${id}/profile`)
        .set("Authorization", `Bearer ${token}`)
        .expect(404);
      expect((res.body as ErrorResponseBody).error.code).toBe(
        "USER_NOT_FOUND",
      );
    }
  });

  it("denies access with 403 FORBIDDEN when target user has blocked requester", async () => {
    const token = await signTestAccessToken({
      sub: requester.id,
      email: requester.email,
      role: requester.role,
    });

    await userBlockRepository.createBlock({
      blockerUserId: targetId,
      blockedUserId: requesterId,
    });

    const res = await request(app.getHttpServer())
      .get(`/api/v1/users/${targetId}/profile`)
      .set("Authorization", `Bearer ${token}`)
      .expect(403);

    expect((res.body as ErrorResponseBody).error.code).toBe("FORBIDDEN");
  });
});
