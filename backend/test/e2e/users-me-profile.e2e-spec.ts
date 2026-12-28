import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { OwnUserProfileResponseDto } from "../../src/presentation/http/dto/own-user-profile-response.dto";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp, E2E_TEST_CONFIG } from "../helpers/create-e2e-app";

interface ProfileSuccessBody {
  success: true;
  data: OwnUserProfileResponseDto;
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
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("GET /api/v1/users/me/profile (e2e)", () => {
  const userId = DEFAULT_TEST_USER_ID;

  let app: INestApplication<App>;
  let storedUser: InMemoryStoredUser;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;

    storedUser = userRepository.seed(
      buildStoredUser({
        id: userId,
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        blockedAt: new Date("2026-12-09T00:00:00.000Z"),
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("returns the authenticated user's own profile with YYYY-MM-DD dateOfBirth and excludes sensitive fields", async () => {
    storedUser.passwordHash = "$argon2id$must-never-leak";
    const token = await signTestAccessToken();

    const res = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Request-Id", "req-own-profile-1")
      .expect(200);

    const body = res.body as ProfileSuccessBody;
    expect(body.success).toBe(true);
    expect(body.meta.requestId).toBe("req-own-profile-1");
    expect(res.headers["x-request-id"]).toBe("req-own-profile-1");
    expect(body.data).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      phoneNo: "+919876543210",
      dateOfBirth: "2001-05-14",
      profileImage: "https://cdn.example.com/public/profiles/uuid.webp",
      bio: "Midfielder",
      location: "Kochi, Kerala",
      showOnlineStatus: true,
      lastSeenAt: "2026-12-14T09:25:00.000Z",
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("otp");
    expect(serialized).not.toContain("refreshToken");
    expect(serialized).not.toContain("accessToken");
    expect(serialized).not.toContain("blockedAt");
    expect(serialized).not.toContain("erasureRequestedAt");
    expect(serialized).not.toContain("erasureScheduledAt");
    expect("userId" in body.data).toBe(false);
    expect("email" in body.data).toBe(false);
  });

  it("handles nullable profile fields cleanly", async () => {
    storedUser.profile = {
      ...storedUser.profile!,
      phoneNo: null,
      dateOfBirth: null,
      profileImage: null,
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: null,
    };
    const token = await signTestAccessToken();

    const res = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect((res.body as ProfileSuccessBody).data).toEqual({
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
  });

  it("returns 404 PROFILE_NOT_FOUND when active user has no UserProfile row", async () => {
    storedUser.profile = null;
    const token = await signTestAccessToken();

    const res = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(404);

    const body = res.body as ErrorResponseBody;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe("PROFILE_NOT_FOUND");
  });

  it("rejects missing, invalid-signature, expired, and revoked access tokens with 401 UNAUTHORIZED", async () => {
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    const invalidSigToken = await signTestAccessToken(
      {},
      "wrong-access-secret-minimum-32-chars-long-9999",
    );
    await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${invalidSigToken}`)
      .expect(401);

    const expiredToken = await signTestAccessToken(
      {},
      E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
      -10,
    );
    await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const validToken = await signTestAccessToken();
    authSessionStore.forceRevokeUser(userId);
    const revokedRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${validToken}`)
      .expect(401);
    expect((revokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("rejects blocked, inactive, and deleted users cleanly", async () => {
    const token = await signTestAccessToken();

    storedUser.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    storedUser.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    userRepository.usersById.delete(userId);
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("returns 500 without leaking secrets when findOwnProfileByUserId fails", async () => {
    const token = await signTestAccessToken();
    userRepository.findOwnProfileByUserId.mockRejectedValueOnce(
      new Error("PostgreSQL query timeout"),
    );

    const failRes = await request(app.getHttpServer())
      .get("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .expect(500);

    expect((failRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
    expect(JSON.stringify(failRes.body)).not.toContain(token);
    expect(JSON.stringify(failRes.body)).not.toContain(
      E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
    );
  });
});

describe("PATCH /api/v1/users/me/profile (e2e)", () => {
  const userId = DEFAULT_TEST_USER_ID;

  let app: INestApplication<App>;
  let storedUser: InMemoryStoredUser;
  let userRepository: InMemoryUserRepository;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;

    storedUser = userRepository.seed(
      buildStoredUser({
        id: userId,
        email: "player@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("performs full update, partial update preserving omitted fields, and clears nullable fields without returning sensitive data", async () => {
    storedUser.passwordHash = "$argon2id$never-exposed";
    const token = await signTestAccessToken();

    const fullRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Request-Id", "req-patch-full")
      .send({
        userName: "   Rahul_Updated  ",
        displayName: "  Rahul Menon Jr  ",
        phoneNo: " +91 98765-43210 ",
        dateOfBirth: "2002-05-14",
        bio: " Striker in Ernakulam ",
        location: " Ernakulam, Kerala ",
        showOnlineStatus: false,
      })
      .expect(200);

    const fullBody = fullRes.body as ProfileSuccessBody;
    expect(fullBody.success).toBe(true);
    expect(fullBody.meta.requestId).toBe("req-patch-full");
    expect(fullBody.data).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_updated",
      displayName: "Rahul Menon Jr",
      phoneNo: "+91 98765-43210",
      dateOfBirth: "2002-05-14",
      profileImage: "https://cdn.example.com/public/profiles/uuid.webp",
      bio: "Striker in Ernakulam",
      location: "Ernakulam, Kerala",
      showOnlineStatus: false,
      lastSeenAt: "2026-12-14T09:25:00.000Z",
    });

    // Partial update preserves previously updated fields
    const partialRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        location: "Kozhikode, Kerala",
      })
      .expect(200);

    expect((partialRes.body as ProfileSuccessBody).data).toMatchObject({
      userName: "rahul_updated",
      displayName: "Rahul Menon Jr",
      phoneNo: "+91 98765-43210",
      dateOfBirth: "2002-05-14",
      bio: "Striker in Ernakulam",
      location: "Kozhikode, Kerala",
      showOnlineStatus: false,
    });

    // Nullable fields cleared explicitly with null
    const clearedRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({
        phoneNo: null,
        dateOfBirth: null,
        bio: null,
        location: null,
      })
      .expect(200);

    expect((clearedRes.body as ProfileSuccessBody).data).toEqual({
      id: "profile-uuid-1",
      userName: "rahul_updated",
      displayName: "Rahul Menon Jr",
      phoneNo: null,
      dateOfBirth: null,
      profileImage: "https://cdn.example.com/public/profiles/uuid.webp",
      bio: null,
      location: null,
      showOnlineStatus: false,
      lastSeenAt: "2026-12-14T09:25:00.000Z",
    });

    const serialized = JSON.stringify(clearedRes.body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("otp");
    expect(serialized).not.toContain("refreshToken");
    expect("userId" in (clearedRes.body as ProfileSuccessBody).data).toBe(false);
    expect("email" in (clearedRes.body as ProfileSuccessBody).data).toBe(false);
  });

  it("rejects empty body, invalid fields, underage DOB, and unknown/system-managed fields with 400 VALIDATION_ERROR", async () => {
    const token = await signTestAccessToken();

    for (const badBody of [
      {},
      { bio: "" },
      { userName: "123456" },
      { displayName: "__%^" },
      { dateOfBirth: "2020-01-01" },
      { phoneNo: "not-a-phone" },
      { role: "ADMIN" },
      { userId: "00000000-0000-0000-0000-000000000000" },
      { profileImage: "https://evil.example.com/a.png" },
      { unknownField: "value" },
    ]) {
      const res = await request(app.getHttpServer())
        .patch("/api/v1/users/me/profile")
        .set("Authorization", `Bearer ${token}`)
        .send(badBody)
        .expect(400);

      expect((res.body as ErrorResponseBody).error.code).toBe(
        "VALIDATION_ERROR",
      );
    }
  });

  it("allows updating with unchanged own userName and rejects duplicate userName with 409 USERNAME_TAKEN", async () => {
    userRepository.seed(
      buildStoredUser({
        id: "660e8400-e29b-41d4-a716-446655440001",
        email: "other@example.com",
        userName: "taken_player",
        displayName: "Other Player",
      }),
    );

    const token = await signTestAccessToken();

    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ userName: "rahul_kerala" })
      .expect(200);

    const conflictRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ userName: "TAKEN_PLAYER" })
      .expect(409);

    expect((conflictRes.body as ErrorResponseBody).error.code).toBe(
      "USERNAME_TAKEN",
    );
  });

  it("rejects unauthenticated requests and returns 404 PROFILE_NOT_FOUND when profile record is missing", async () => {
    await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .send({ bio: "Updated bio" })
      .expect(401);

    storedUser.profile = null;
    const token = await signTestAccessToken();

    const notFoundRes = await request(app.getHttpServer())
      .patch("/api/v1/users/me/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ bio: "Updated bio" })
      .expect(404);

    expect((notFoundRes.body as ErrorResponseBody).error.code).toBe(
      "PROFILE_NOT_FOUND",
    );
  });
});
