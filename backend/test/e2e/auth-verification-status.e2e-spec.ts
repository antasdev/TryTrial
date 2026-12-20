import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import type { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import type { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";
import { registerSampleUser } from "../helpers/auth-flow.helper";
import { createE2eApp } from "../helpers/create-e2e-app";

interface VerificationStatusResponseBody {
  success: true;
  data: {
    status: string;
    isVerified: boolean;
    emailVerifiedAt: string | null;
    resendAvailableAt: string | null;
  };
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

describe("POST /api/v1/auth/verification-status (e2e)", () => {
  let app: INestApplication<App>;
  let userRepository: InMemoryUserRepository;
  let verificationStore: InMemoryVerificationStore;
  let emailSender: FakeEmailSender;

  beforeEach(async () => {
    const ctx = await createE2eApp();
    app = ctx.app;
    userRepository = ctx.userRepository;
    verificationStore = ctx.verificationStore;
    emailSender = ctx.emailSender;
  });

  afterEach(async () => {
    await app.close();
  });

  it("checks PENDING_VERIFICATION status before verify, consumes single-use token, and preserves OTP", async () => {
    const user1 = await registerSampleUser(app, emailSender, {
      email: "pending1@example.com",
      userName: "pending_1",
    });

    const firstCheck = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user1.verificationToken })
      .expect(200);

    const statusBody = firstCheck.body as VerificationStatusResponseBody;
    expect(statusBody.success).toBe(true);
    expect(statusBody.data.status).toBe("PENDING_VERIFICATION");
    expect(statusBody.data.isVerified).toBe(false);
    expect(statusBody.data.emailVerifiedAt).toBeNull();
    expect(typeof statusBody.data.resendAvailableAt).toBe("string");
    expect(typeof statusBody.meta.requestId).toBe("string");
    expect(firstCheck.headers["set-cookie"]).toBeUndefined();

    // OTP record must remain untouched so user can verify afterwards
    expect(verificationStore.otpByUserId.get(user1.userId)?.consumed).toBe(
      false,
    );
    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: user1.email, otp: user1.otp })
      .expect(200);

    // Reusing the same single-use verificationToken must fail with 401
    const replayCheck = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user1.verificationToken })
      .expect(401);
    expect((replayCheck.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("reflects authoritative PostgreSQL ACTIVE status after email verification", async () => {
    const user2 = await registerSampleUser(app, emailSender, {
      email: "verified2@example.com",
      userName: "verified_2",
    });

    await request(app.getHttpServer())
      .post("/api/v1/auth/verify-email")
      .send({ email: user2.email, otp: user2.otp })
      .expect(200);

    const statusAfterVerify = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: user2.verificationToken })
      .expect(200);

    const body = statusAfterVerify.body as VerificationStatusResponseBody;
    expect(body.data.status).toBe("ACTIVE");
    expect(body.data.isVerified).toBe(true);
    expect(typeof body.data.emailVerifiedAt).toBe("string");
    expect(body.data.resendAvailableAt).toBeNull();
    expect(statusAfterVerify.headers["set-cookie"]).toBeUndefined();
  });

  it("handles concurrent status requests atomically so token works at most once", async () => {
    const reg = await registerSampleUser(app, emailSender, {
      email: "conc@example.com",
      userName: "conc_1",
    });

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/verification-status")
        .send({ verificationToken: reg.verificationToken }),
      request(app.getHttpServer())
        .post("/api/v1/auth/verification-status")
        .send({ verificationToken: reg.verificationToken }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });

  it("rejects invalid, expired, and missing-user tokens with uniform 401 VERIFICATION_TOKEN_INVALID and missing body with 400", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({})
      .expect(400);

    const invalidRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: "unknown_invalid_token_123456" })
      .expect(401);
    expect((invalidRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const expiredUser = await registerSampleUser(app, emailSender, {
      email: "exp@example.com",
      userName: "exp_1",
    });
    for (const entry of verificationStore.tokenByHash.values()) {
      entry.expiresAt = Date.now() - 1000;
    }
    const expiredRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: expiredUser.verificationToken })
      .expect(401);
    expect((expiredRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );

    const missingDbUser = await registerSampleUser(app, emailSender, {
      email: "nodb@example.com",
      userName: "nodb_1",
    });
    userRepository.usersById.delete(missingDbUser.userId);
    const missingUserRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: missingDbUser.verificationToken })
      .expect(401);
    expect((missingUserRes.body as ErrorResponseBody).error.code).toBe(
      "VERIFICATION_TOKEN_INVALID",
    );
  });

  it("preserves token across PostgreSQL failure so retry succeeds, then rejects subsequent reuse", async () => {
    const reg = await registerSampleUser(app, emailSender, {
      email: "dbretry@example.com",
      userName: "dbretry_1",
    });

    userRepository.findForVerificationById.mockRejectedValueOnce(
      new Error("Temporary PostgreSQL connection error"),
    );

    const dbFailRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(500);
    expect((dbFailRes.body as ErrorResponseBody).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );

    // Retry must succeed because the token was preserved on DB failure
    const retryRes = await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(200);
    expect((retryRes.body as VerificationStatusResponseBody).data.status).toBe(
      "PENDING_VERIFICATION",
    );

    // Replay after successful retry must return 401
    await request(app.getHttpServer())
      .post("/api/v1/auth/verification-status")
      .send({ verificationToken: reg.verificationToken })
      .expect(401);
  });
});
