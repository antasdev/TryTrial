import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  buildStoredUser,
  DEFAULT_TEST_USER_ID,
  type InMemoryStoredUser,
} from "../factories/user.factory";
import type { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { signTestAccessToken } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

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

interface BlockCreatedResponseBody {
  success: true;
  data: {
    id: string;
    blockedUserId: string;
    blockedAt: string;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface UnblockResponseBody {
  success: true;
  data: {
    unblockedUserId: string;
    unblocked: true;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

interface ListBlocksResponseBody {
  success: true;
  data: Array<{
    blockId: string;
    blockedUserId: string;
    userName: string | null;
    displayName: string | null;
    profileImageUrl: string | null;
    blockedAt: string;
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

describe("User Blocking Endpoints (/api/v1/users/blocks) (e2e)", () => {
  const userAId = DEFAULT_TEST_USER_ID;
  const userBId = "550e8400-e29b-41d4-a716-446655440001";
  const userCId = "550e8400-e29b-41d4-a716-446655440002";

  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let userBlockRepository: InMemoryUserBlockRepository;
  let userA: InMemoryStoredUser;
  let userB: InMemoryStoredUser;
  let userC: InMemoryStoredUser;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    userBlockRepository = ctx.userBlockRepository;

    userA = userRepository.seed(
      buildStoredUser({
        id: userAId,
        email: "usera@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        userName: "user_alpha",
        displayName: "User Alpha",
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
      }),
    );

    userB = userRepository.seed(
      buildStoredUser({
        id: userBId,
        email: "userb@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        userName: "user_beta",
        displayName: "User Beta",
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-uuid-b",
          userId: userBId,
          userName: "user_beta",
          displayName: "User Beta",
          phoneNo: "+919876500002",
          dateOfBirth: new Date("1999-02-02T00:00:00.000Z"),
          profileImage: "public/users/user-b/avatar.webp",
          bio: "Secret bio B",
          location: "Thrissur",
        },
      }),
    );

    userC = userRepository.seed(
      buildStoredUser({
        id: userCId,
        email: "userc@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        userName: "user_gamma",
        displayName: "User Gamma",
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        profile: {
          id: "profile-uuid-c",
          userId: userCId,
          userName: "user_gamma",
          displayName: "User Gamma",
          profileImage: null,
        },
      }),
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("rejects unauthenticated requests to all UserBlock routes with 401", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .send({ blockedUserId: userBId })
      .expect(401);

    await request(app.getHttpServer())
      .delete(`/api/v1/users/blocks/${userBId}`)
      .expect(401);

    await request(app.getHttpServer()).get("/api/v1/users/blocks").expect(401);
  });

  it("rejects inactive or suspended authenticated callers via JwtAuthGuard", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });

    userA.status = AccountStatus.INACTIVE;
    await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(403);

    userA.status = AccountStatus.BLOCKED;
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(403);
  });

  it("creates a directional block, preserves both users' ACTIVE status, and rejects duplicates", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });
    const tokenB = await signTestAccessToken({
      sub: userB.id,
      email: userB.email,
      role: userB.role,
    });

    const createRes = await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(201);

    const createdBody = createRes.body as BlockCreatedResponseBody;
    expect(createdBody.success).toBe(true);
    expect(createdBody.data).toEqual({
      id: expect.any(String) as string,
      blockedUserId: userBId,
      blockedAt: expect.any(String) as string,
    });

    // Blocking does not alter either user's status or admin suspension fields
    expect(userRepository.getById(userAId)?.status).toBe(AccountStatus.ACTIVE);
    expect(userRepository.getById(userBId)?.status).toBe(AccountStatus.ACTIVE);
    expect(userRepository.getById(userBId)?.blockedAt).toBeNull();
    expect(userRepository.getById(userBId)?.blockedBy).toBeNull();

    // Reverse block B -> A was NOT created automatically
    const bListRes = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenB}`)
      .expect(200);
    expect((bListRes.body as ListBlocksResponseBody).data).toEqual([]);

    // Duplicate block returns 409 USER_ALREADY_BLOCKED
    const dupRes = await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(409);
    expect((dupRes.body as ErrorResponseBody).error.code).toBe(
      "USER_ALREADY_BLOCKED",
    );
  });

  it("rejects self-blocking with 400 CANNOT_BLOCK_SELF and rejects malformed bodies with 400 VALIDATION_ERROR", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });

    const selfRes = await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userAId })
      .expect(400);
    expect((selfRes.body as ErrorResponseBody).error.code).toBe(
      "CANNOT_BLOCK_SELF",
    );

    const extraFieldRes = await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId, blockerUserId: userCId })
      .expect(400);
    expect((extraFieldRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );

    const badUuidBodyRes = await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: "not-a-uuid" })
      .expect(400);
    expect((badUuidBodyRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("returns uniform 404 USER_NOT_FOUND for nonexistent, inactive, suspended, and pending targets", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });

    const inactiveUser = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440010",
        email: "inactive@example.com",
        status: AccountStatus.INACTIVE,
        userName: "inactive_u",
      }),
    );
    const suspendedUser = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440011",
        email: "suspended@example.com",
        status: AccountStatus.BLOCKED,
        userName: "suspended_u",
      }),
    );
    const pendingUser = userRepository.seed(
      buildStoredUser({
        id: "550e8400-e29b-41d4-a716-446655440012",
        email: "pending@example.com",
        status: AccountStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        userName: "pending_u",
      }),
    );

    for (const targetId of [
      "550e8400-e29b-41d4-a716-446655440099",
      inactiveUser.id,
      suspendedUser.id,
      pendingUser.id,
    ]) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/users/blocks")
        .set("Authorization", `Bearer ${tokenA}`)
        .send({ blockedUserId: targetId })
        .expect(404);
      expect((res.body as ErrorResponseBody).error.code).toBe(
        "USER_NOT_FOUND",
      );
    }
  });

  it("enforces directional unblocking, cross-user block protection, and invalid param validation", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });
    const tokenB = await signTestAccessToken({
      sub: userB.id,
      email: userB.email,
      role: userB.role,
    });

    // A blocks B, B blocks A, B blocks C
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ blockedUserId: userAId })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ blockedUserId: userCId })
      .expect(201);

    // User A cannot delete User B's block against User C
    const crossDeleteRes = await request(app.getHttpServer())
      .delete(`/api/v1/users/blocks/${userCId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(404);
    expect((crossDeleteRes.body as ErrorResponseBody).error.code).toBe(
      "BLOCK_RELATIONSHIP_NOT_FOUND",
    );

    // User A unblocks User B -> removes A -> B only; B -> A and B -> C remain
    const unblockRes = await request(app.getHttpServer())
      .delete(`/api/v1/users/blocks/${userBId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    expect((unblockRes.body as UnblockResponseBody).data).toEqual({
      unblockedUserId: userBId,
      unblocked: true,
    });

    expect(userBlockRepository.getAllBlocks()).toHaveLength(2);

    const bListRes = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenB}`)
      .expect(200);
    expect(
      (bListRes.body as ListBlocksResponseBody).data
        .map((item) => item.blockedUserId)
        .sort(),
    ).toEqual([userAId, userCId].sort());

    // Invalid UUID param returns 400 VALIDATION_ERROR
    const invalidParamRes = await request(app.getHttpServer())
      .delete("/api/v1/users/blocks/not-a-uuid")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(400);
    expect((invalidParamRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("lists only current user's blocked users with pagination and omits private account/profile fields", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });
    const tokenC = await signTestAccessToken({
      sub: userC.id,
      email: userC.email,
      role: userC.role,
    });

    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userCId })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenC}`)
      .send({ blockedUserId: userBId })
      .expect(201);

    const listRes = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .query({ page: 1, limit: 1 })
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    const body = listRes.body as ListBlocksResponseBody;
    expect(body.success).toBe(true);
    expect(body.pagination).toEqual({
      page: 1,
      limit: 1,
      totalItems: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });
    expect(body.data).toHaveLength(1);

    const fullRes = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    const fullBody = fullRes.body as ListBlocksResponseBody;
    expect(fullBody.data).toHaveLength(2);

    const itemB = fullBody.data.find((i) => i.blockedUserId === userBId);
    expect(itemB).toEqual({
      blockId: expect.any(String) as string,
      blockedUserId: userBId,
      userName: "user_beta",
      displayName: "User Beta",
      profileImageUrl:
        "https://trytrial-test-public.s3.us-east-1.amazonaws.com/public/users/user-b/avatar.webp",
      blockedAt: expect.any(String) as string,
    });

    const serialized = JSON.stringify(fullBody);
    expect(serialized).not.toContain("userb@example.com");
    expect(serialized).not.toContain("+919876500002");
    expect(serialized).not.toContain("1999-02-02");
    expect(serialized).not.toContain("Secret bio B");
    expect(serialized).not.toContain("Thrissur");
    expect(serialized).not.toContain("passwordHash");

    // Invalid pagination query rejected with 400 VALIDATION_ERROR
    const badQueryRes = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .query({ page: "1.5" })
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(400);
    expect((badQueryRes.body as ErrorResponseBody).error.code).toBe(
      "VALIDATION_ERROR",
    );
  });

  it("breaks equal blockedAt timestamps deterministically in blocked-user pagination", async () => {
    const tokenA = await signTestAccessToken({
      sub: userA.id,
      email: userA.email,
      role: userA.role,
    });

    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userBId })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/users/blocks")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ blockedUserId: userCId })
      .expect(201);

    const blocks = userBlockRepository.getAllBlocks();
    const identicalTime = new Date("2026-12-29T12:00:00.000Z");
    blocks[0].id = "11111111-1111-4111-8111-111111111111";
    blocks[0].blockedAt = identicalTime;
    blocks[1].id = "22222222-2222-4222-8222-222222222222";
    blocks[1].blockedAt = identicalTime;

    const firstCall = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .query({ page: 1, limit: 2 })
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);
    const secondCall = await request(app.getHttpServer())
      .get("/api/v1/users/blocks")
      .query({ page: 1, limit: 2 })
      .set("Authorization", `Bearer ${tokenA}`)
      .expect(200);

    expect((firstCall.body as ListBlocksResponseBody).data.map((i) => i.blockId)).toEqual([
      "22222222-2222-4222-8222-222222222222",
      "11111111-1111-4111-8111-111111111111",
    ]);
    expect((secondCall.body as ListBlocksResponseBody).data.map((i) => i.blockId)).toEqual([
      "22222222-2222-4222-8222-222222222222",
      "11111111-1111-4111-8111-111111111111",
    ]);
  });
});
