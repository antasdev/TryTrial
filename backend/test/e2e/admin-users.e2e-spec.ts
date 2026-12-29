import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import {
  loginSampleUser,
  registerSampleUser,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";
import {
  createE2eApp,
  E2E_TRUSTED_ORIGIN,
} from "../helpers/create-e2e-app";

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

interface AdminListResponseBody {
  success: true;
  data: Array<{
    id: string;
    email: string;
    role: string;
    status: string;
    emailVerifiedAt: string | null;
    blockedAt: string | null;
    blockedBy: string | null;
    createdAt: string;
    profile: {
      userName: string;
      displayName: string;
    } | null;
  }>;
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

describe("Admin User Management Endpoints (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let authSessionStore: InMemoryAuthSessionStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    authSessionStore = ctx.authSessionStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  const createVerifiedUser = async (
    email: string,
    userName: string,
    displayName: string,
    role: UserRole = UserRole.USER,
  ) => {
    const reg = await registerSampleUser(app, emailSender, {
      email,
      userName,
      displayName,
    });
    await verifySampleEmail(app, reg.email, reg.otp);
    const stored = userRepository.getById(reg.userId);
    if (stored) {
      stored.role = role;
    }
    return loginSampleUser(app, reg.email);
  };

  it("enforces 401 for unauthenticated callers and 403 FORBIDDEN for USER callers", async () => {
    const fakeId = "550e8400-e29b-41d4-a716-446655440099";

    await request(app.getHttpServer()).get("/api/v1/admin/users").expect(401);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${fakeId}/suspend`)
      .expect(401);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${fakeId}/reactivate`)
      .expect(401);

    const userSession = await createVerifiedUser(
      "normal@example.com",
      "normal_user",
      "Normal Player",
      UserRole.USER,
    );

    const listForbidden = await request(app.getHttpServer())
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${userSession.accessToken}`)
      .expect(403);
    expect((listForbidden.body as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );

    const suspendForbidden = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${fakeId}/suspend`)
      .set("Authorization", `Bearer ${userSession.accessToken}`)
      .expect(403);
    expect((suspendForbidden.body as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );

    const reactivateForbidden = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${fakeId}/reactivate`)
      .set("Authorization", `Bearer ${userSession.accessToken}`)
      .expect(403);
    expect((reactivateForbidden.body as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );
  });

  it("lists users with pagination, search, role/status filtering, sorting, and excludes sensitive fields", async () => {
    const admin = await createVerifiedUser(
      "admin@example.com",
      "platform_admin",
      "Platform Admin",
      UserRole.ADMIN,
    );
    await createVerifiedUser(
      "alpha@example.com",
      "alpha_striker",
      "Alpha Striker",
    );
    const beta = await createVerifiedUser(
      "beta@example.com",
      "beta_keeper",
      "Beta Keeper",
    );
    await registerSampleUser(app, emailSender, {
      email: "pending@example.com",
      userName: "pending_user",
      displayName: "Pending User",
    });
    const betaRecord = userRepository.getById(beta.userId);
    if (betaRecord) {
      betaRecord.status = AccountStatus.BLOCKED;
      betaRecord.blockedAt = new Date("2026-12-28T10:00:00.000Z");
      betaRecord.blockedBy = admin.userId;
      if (betaRecord.profile) {
        betaRecord.profile.phoneNo = "+919999999999";
        betaRecord.profile.dateOfBirth = new Date("1999-01-01T00:00:00.000Z");
      }
    }

    const defaultRes = await request(app.getHttpServer())
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .expect(200);
    const defaultBody = defaultRes.body as AdminListResponseBody;
    expect(defaultBody.success).toBe(true);
    expect(defaultBody.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 4,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });

    // Strict omission of private fields
    const serialized = JSON.stringify(defaultBody);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("+919999999999");
    expect(serialized).not.toContain("1999-01-01");

    // Search + status + role filtering
    const filteredRes = await request(app.getHttpServer())
      .get("/api/v1/admin/users")
      .query({
        role: UserRole.USER,
        status: AccountStatus.BLOCKED,
        q: "KEEPER",
        page: 1,
        limit: 1,
        sortBy: "status",
        sortOrder: "asc",
      })
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .expect(200);
    const filteredBody = filteredRes.body as AdminListResponseBody;
    expect(filteredBody.data).toHaveLength(1);
    expect(filteredBody.data[0]).toMatchObject({
      id: beta.userId,
      email: "beta@example.com",
      role: UserRole.USER,
      status: AccountStatus.BLOCKED,
      blockedBy: admin.userId,
      profile: {
        userName: "beta_keeper",
        displayName: "Beta Keeper",
      },
    });
    expect(filteredBody.pagination).toEqual({
      page: 1,
      limit: 1,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });

    // Rejects invalid query parameters
    for (const badQuery of [
      { page: 0 },
      { limit: 51 },
      { sortBy: "passwordHash" },
      { unknownFilter: "true" },
    ]) {
      const badRes = await request(app.getHttpServer())
        .get("/api/v1/admin/users")
        .query(badQuery)
        .set("Authorization", `Bearer ${admin.accessToken}`)
        .expect(400);
      expect((badRes.body as ErrorResponseBody).error.code).toBe(
        "VALIDATION_ERROR",
      );
    }
  });

  it("suspends and reactivates USER accounts, revokes old tokens, preserves watermark across reactivation, and enforces admin safety guards", async () => {
    const admin1 = await createVerifiedUser(
      "admin1@example.com",
      "admin_one",
      "Admin One",
      UserRole.ADMIN,
    );
    const admin2 = await createVerifiedUser(
      "admin2@example.com",
      "admin_two",
      "Admin Two",
      UserRole.ADMIN,
    );
    const target = await createVerifiedUser(
      "target@example.com",
      "target_user",
      "Target User",
      UserRole.USER,
    );
    const missingId = "550e8400-e29b-41d4-a716-446655440999";

    // Self-suspension & another ADMIN suspension rejected with 403 FORBIDDEN
    const selfRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin1.userId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(403);
    expect((selfRes.body as ErrorResponseBody).error.code).toBe("FORBIDDEN");

    const otherAdminSuspendRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin2.userId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(403);
    expect((otherAdminSuspendRes.body as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );

    const otherAdminReactivateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${admin2.userId}/reactivate`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(403);
    expect((otherAdminReactivateRes.body as ErrorResponseBody).error.code).toBe(
      "FORBIDDEN",
    );

    // Invalid UUID -> 400; invalid suspend body -> 400; missing user -> 404
    await request(app.getHttpServer())
      .post("/api/v1/admin/users/not-a-uuid/suspend")
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(400);
    const invalidReasonRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${target.userId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .send({ reason: "a".repeat(501) })
      .expect(400);
    expect((invalidReasonRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${missingId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${missingId}/reactivate`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(404);

    // Suspend USER -> 200 OK
    const suspendRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${target.userId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .send({ reason: "Terms of service violation" })
      .expect(200);
    expect((suspendRes.body as { data: unknown }).data).toEqual({
      userId: target.userId,
      status: AccountStatus.BLOCKED,
      blockedAt: expect.any(String) as unknown,
      blockedBy: admin1.userId,
    });

    // Old access & refresh tokens fail
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${target.accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${target.refreshToken}`,
        `XSRF-TOKEN=${target.csrfToken}`,
      ])
      .set("X-CSRF-Token", target.csrfToken)
      .expect(403);

    // Duplicate suspend -> 422 INVALID_ACCOUNT_STATE
    const dupSuspend = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${target.userId}/suspend`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(422);
    expect((dupSuspend.body as ErrorResponseBody).error.code).toBe(
      "INVALID_ACCOUNT_STATE",
    );

    const watermarkBefore = authSessionStore.revokedBeforeByUser.get(
      target.userId,
    );
    expect(watermarkBefore).toBeDefined();

    // Reactivate USER -> 200 OK, watermark preserved
    const reactivateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${target.userId}/reactivate`)
      .set("Authorization", `Bearer ${admin1.accessToken}`)
      .expect(200);
    expect((reactivateRes.body as { data: unknown }).data).toEqual({
      userId: target.userId,
      status: AccountStatus.ACTIVE,
    });

    expect(authSessionStore.revokedBeforeByUser.get(target.userId)).toBe(
      watermarkBefore,
    );

    // Old pre-suspension access & refresh tokens remain invalid after reactivation
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${target.accessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", E2E_TRUSTED_ORIGIN)
      .set("Cookie", [
        `refreshToken=${target.refreshToken}`,
        `XSRF-TOKEN=${target.csrfToken}`,
      ])
      .set("X-CSRF-Token", target.csrfToken)
      .expect(401);

    // Fresh login after reactivation works cleanly
    const fresh = await loginSampleUser(app, "target@example.com");
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${fresh.accessToken}`)
      .expect(200);
  });

  it("rejects reactivation of pending verification, pending erasure, and completed erasure accounts with 422", async () => {
    const admin = await createVerifiedUser(
      "admin-guard@example.com",
      "admin_guard",
      "Admin Guard",
      UserRole.ADMIN,
    );

    const pendingReg = await registerSampleUser(app, emailSender, {
      email: "unverified@example.com",
      userName: "unverified_user",
      displayName: "Unverified User",
    });
    const pendingRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${pendingReg.userId}/reactivate`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .expect(422);
    expect((pendingRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_ACCOUNT_STATE",
    );

    const erasureUser = await createVerifiedUser(
      "erasure-pending@example.com",
      "erasure_pending",
      "Erasure Pending",
    );
    await request(app.getHttpServer())
      .post("/api/v1/users/me/erasure-request")
      .set("Authorization", `Bearer ${erasureUser.accessToken}`)
      .expect(202);

    const erasureReactivateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${erasureUser.userId}/reactivate`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .expect(422);
    expect((erasureReactivateRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_ACCOUNT_STATE",
    );

    const stored = userRepository.getById(erasureUser.userId);
    if (stored) {
      stored.erasureCompletedAt = new Date();
    }
    const completedReactivateRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${erasureUser.userId}/reactivate`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .expect(422);
    expect((completedReactivateRes.body as ErrorResponseBody).error.code).toBe(
      "INVALID_ACCOUNT_STATE",
    );
  });
});
