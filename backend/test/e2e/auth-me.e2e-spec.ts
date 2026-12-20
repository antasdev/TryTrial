import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { CurrentUserResponseDto } from "../../src/presentation/http/mappers/user-response.mapper";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp, E2E_TEST_CONFIG } from "../helpers/create-e2e-app";

interface MeSuccessBody {
  success: true;
  data: CurrentUserResponseDto;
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

describe("GET /api/v1/auth/me (e2e)", () => {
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

  it("returns the current authenticated user with profile using authoritative DB role and excludes sensitive fields", async () => {
    storedUser.role = UserRole.ADMIN;
    storedUser.passwordHash = "$argon2id$must-never-leak";
    const token = await signTestAccessToken({ role: UserRole.USER });

    const res = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    const body = res.body as MeSuccessBody;
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      id: userId,
      email: "player@example.com",
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: "2026-12-10T08:05:00.000Z",
      profile: {
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
        profileImageUrl: "https://cdn.example.com/public/profiles/uuid.webp",
        location: "Kochi, Kerala",
        showOnlineStatus: true,
      },
      hasPlayerProfile: false,
      activeClubMembership: null,
    });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("$argon2id$");
    expect(serialized).not.toContain("blockedAt");
    expect(serialized).not.toContain("erasureRequestedAt");
    expect(serialized).not.toContain("phoneNo");
    expect(serialized).not.toContain("dateOfBirth");
    expect(serialized).not.toContain("lastSeenAt");
    expect(serialized).not.toContain("refreshToken");
    expect(serialized).not.toContain("otp");
  });

  it("handles users without optional profile safely", async () => {
    storedUser.profile = null;
    const token = await signTestAccessToken();

    const res = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect((res.body as MeSuccessBody).data.profile).toBeNull();
  });

  it("rejects missing Authorization header, invalid access token, expired token, and revoked user with 401 UNAUTHORIZED", async () => {
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );

    const invalidSigToken = await signTestAccessToken(
      {},
      "wrong-access-secret-minimum-32-chars-long-9999",
    );
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${invalidSigToken}`)
      .expect(401);

    const expiredToken = await signTestAccessToken(
      {},
      E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
      -10,
    );
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const validToken = await signTestAccessToken();
    authSessionStore.forceRevokeUser(userId);
    const revokedRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${validToken}`)
      .expect(401);
    expect((revokedRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("rejects blocked, inactive, and missing users cleanly", async () => {
    const token = await signTestAccessToken();

    storedUser.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((blockedRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );

    storedUser.status = AccountStatus.INACTIVE;
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(403);
    expect((inactiveRes.body as ErrorResponseBody).error.code).toBe(
      "ACCOUNT_INACTIVE",
    );

    userRepository.usersById.delete(userId);
    const missingRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${token}`)
      .expect(401);
    expect((missingRes.body as ErrorResponseBody).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("returns 500 without leaking secrets when findById fails", async () => {
    const token = await signTestAccessToken();
    userRepository.findById.mockRejectedValueOnce(
      new Error("PostgreSQL read timeout"),
    );

    const failRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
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
