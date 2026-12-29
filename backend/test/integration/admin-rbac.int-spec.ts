import { Controller, Get, INestApplication, UseGuards } from "@nestjs/common";
import request from "supertest";
import { App } from "supertest/types";
import { SeedAdminUseCase } from "../../src/application/use-cases/seed-admin.use-case";
import { AccountStatus } from "../../src/domain/enums/account-status.enum";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import { Roles } from "../../src/presentation/http/decorators/roles.decorator";
import { JwtAuthGuard } from "../../src/presentation/http/guards/jwt-auth.guard";
import { RolesGuard } from "../../src/presentation/http/guards/roles.guard";
import { createE2eApp } from "../helpers/create-e2e-app";
import {
  loginSampleUser,
  registerSampleUser,
  verifySampleEmail,
} from "../helpers/auth-flow.helper";

@Controller("test-admin-rbac")
@UseGuards(JwtAuthGuard, RolesGuard)
class TestAdminRbacController {
  @Get("ping")
  @Roles(UserRole.ADMIN)
  ping(): { ok: true } {
    return { ok: true };
  }
}

describe("AdminModule & RBAC Guard Integration (int)", () => {
  let app: INestApplication<App>;

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it("wires AdminModule providers and enforces 401/403/200/BLOCKED through JwtAuthGuard + RolesGuard", async () => {
    const ctx = await createE2eApp({
      extraControllers: [TestAdminRbacController],
    });
    app = ctx.app;

    expect(ctx.moduleFixture.get(RolesGuard)).toBeInstanceOf(RolesGuard);
    expect(ctx.moduleFixture.get(SeedAdminUseCase)).toBeInstanceOf(
      SeedAdminUseCase,
    );

    // 1. Unauthenticated caller -> 401 UNAUTHORIZED
    const unauthRes = await request(app.getHttpServer())
      .get("/api/v1/test-admin-rbac/ping")
      .expect(401);
    expect((unauthRes.body as { error: { code: string } }).error.code).toBe(
      "UNAUTHORIZED",
    );

    // 2. Normal USER caller -> 403 FORBIDDEN
    const userReg = await registerSampleUser(app, ctx.emailSender, {
      email: "user-rbac@example.com",
      userName: "user_rbac",
    });
    await verifySampleEmail(app, userReg.email, userReg.otp);
    const userSession = await loginSampleUser(app, userReg.email);

    const userRes = await request(app.getHttpServer())
      .get("/api/v1/test-admin-rbac/ping")
      .set("Authorization", `Bearer ${userSession.accessToken}`)
      .expect(403);
    expect((userRes.body as { error: { code: string } }).error.code).toBe(
      "FORBIDDEN",
    );

    // 3. Active ADMIN caller -> 200 OK
    const adminReg = await registerSampleUser(app, ctx.emailSender, {
      email: "admin-rbac@example.com",
      userName: "admin_rbac",
    });
    await verifySampleEmail(app, adminReg.email, adminReg.otp);
    const adminRecord = ctx.userRepository.getById(adminReg.userId);
    expect(adminRecord).toBeDefined();
    adminRecord!.role = UserRole.ADMIN;

    const adminSession = await loginSampleUser(app, adminReg.email);
    const adminRes = await request(app.getHttpServer())
      .get("/api/v1/test-admin-rbac/ping")
      .set("Authorization", `Bearer ${adminSession.accessToken}`)
      .expect(200);
    expect(adminRes.body).toEqual({ ok: true });

    // 4. BLOCKED ADMIN caller -> 403 ACCOUNT_SUSPENDED
    adminRecord!.status = AccountStatus.BLOCKED;
    const blockedRes = await request(app.getHttpServer())
      .get("/api/v1/test-admin-rbac/ping")
      .set("Authorization", `Bearer ${adminSession.accessToken}`)
      .expect(403);
    expect((blockedRes.body as { error: { code: string } }).error.code).toBe(
      "ACCOUNT_SUSPENDED",
    );
  });
});
