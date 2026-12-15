import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { createHmac } from "node:crypto";
import { UserRole } from "../../domain/enums/user-role.enum";
import { JwtAuthTokenService } from "./jwt-auth-token.service";

describe("JwtAuthTokenService", () => {
  const validAccessSecret =
    "test-access-secret-key-minimum-32-characters-long-1234";
  const validRefreshSecret =
    "test-refresh-secret-key-minimum-32-characters-long-5678";

  const createService = (
    env: Record<string, string | undefined>,
  ): JwtAuthTokenService => {
    const configService = {
      get: jest.fn((key: string) => env[key]),
    } as unknown as ConfigService;

    return new JwtAuthTokenService(new JwtService(), configService);
  };

  it("skips startup validation during NODE_ENV=test", () => {
    const service = createService({ NODE_ENV: "test" });

    expect(() => service.onModuleInit()).not.toThrow();
  });

  it("validates required distinct 32+ char JWT secrets and valid durations outside test mode", () => {
    expect(() =>
      createService({ NODE_ENV: "development" }).onModuleInit(),
    ).toThrow("JWT_ACCESS_SECRET environment variable is required.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
      }).onModuleInit(),
    ).toThrow("JWT_REFRESH_SECRET environment variable is required.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: "short-secret",
        JWT_REFRESH_SECRET: validRefreshSecret,
      }).onModuleInit(),
    ).toThrow("JWT_ACCESS_SECRET must be at least 32 characters long.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
        JWT_REFRESH_SECRET: "short-secret",
      }).onModuleInit(),
    ).toThrow("JWT_REFRESH_SECRET must be at least 32 characters long.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
        JWT_REFRESH_SECRET: validAccessSecret,
      }).onModuleInit(),
    ).toThrow("JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
        JWT_REFRESH_SECRET: validRefreshSecret,
        JWT_ACCESS_EXPIRES_IN: "invalid-duration",
      }).onModuleInit(),
    ).toThrow(
      "JWT_ACCESS_EXPIRES_IN must be a valid positive duration (e.g., 15m, 7d).",
    );

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
        JWT_REFRESH_SECRET: validRefreshSecret,
        JWT_REFRESH_EXPIRES_IN: "0s",
      }).onModuleInit(),
    ).toThrow("JWT_REFRESH_EXPIRES_IN must be greater than zero.");

    expect(() =>
      createService({
        NODE_ENV: "development",
        JWT_ACCESS_SECRET: validAccessSecret,
        JWT_REFRESH_SECRET: validRefreshSecret,
        JWT_ACCESS_EXPIRES_IN: "15m",
        JWT_REFRESH_EXPIRES_IN: "7d",
      }).onModuleInit(),
    ).not.toThrow();
  });

  it("issues verifiable access and refresh JWTs with HMAC-SHA256 refresh hash and CSRF token", async () => {
    const jwtVerifier = new JwtService();
    const service = createService({
      NODE_ENV: "development",
      JWT_ACCESS_SECRET: validAccessSecret,
      JWT_REFRESH_SECRET: validRefreshSecret,
      JWT_ACCESS_EXPIRES_IN: "15m",
      JWT_REFRESH_EXPIRES_IN: "7d",
    });

    const issued = await service.issueAuthTokens({
      userId: "550e8400-e29b-41d4-a716-446655440000",
      role: UserRole.USER,
    });

    expect(issued.accessExpiresInSeconds).toBe(900);
    expect(issued.refreshExpiresInSeconds).toBe(604_800);
    expect(issued.familyId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(issued.csrfToken.length).toBeGreaterThanOrEqual(32);

    const accessPayload = await jwtVerifier.verifyAsync<{
      sub: string;
      role: string;
      jti: string;
      iat: number;
      exp: number;
    }>(issued.accessToken, { secret: validAccessSecret });

    expect(accessPayload.sub).toBe("550e8400-e29b-41d4-a716-446655440000");
    expect(accessPayload.role).toBe(UserRole.USER);
    expect(accessPayload.jti).toBeTruthy();
    expect(accessPayload.exp - accessPayload.iat).toBe(900);

    await expect(
      jwtVerifier.verifyAsync(issued.accessToken, {
        secret: validRefreshSecret,
      }),
    ).rejects.toThrow();

    const refreshPayload = await jwtVerifier.verifyAsync<{
      sub: string;
      fid: string;
      jti: string;
      type: string;
      iat: number;
      exp: number;
    }>(issued.refreshToken, { secret: validRefreshSecret });

    expect(refreshPayload.sub).toBe("550e8400-e29b-41d4-a716-446655440000");
    expect(refreshPayload.fid).toBe(issued.familyId);
    expect(refreshPayload.jti).toBeTruthy();
    expect(refreshPayload.type).toBe("refresh");
    expect(refreshPayload.exp - refreshPayload.iat).toBe(604_800);

    const expectedHash = createHmac("sha256", validRefreshSecret)
      .update(issued.refreshToken)
      .digest("hex");
    expect(issued.refreshTokenHash).toBe(expectedHash);
    expect(issued.refreshTokenHash).not.toBe(issued.refreshToken);
  });

  it("verifies valid refresh JWTs, rotates tokens within the same familyId, and rejects invalid/expired/wrong-type tokens", async () => {
    const jwtSigner = new JwtService();
    const service = createService({
      NODE_ENV: "development",
      JWT_ACCESS_SECRET: validAccessSecret,
      JWT_REFRESH_SECRET: validRefreshSecret,
      JWT_ACCESS_EXPIRES_IN: "15m",
      JWT_REFRESH_EXPIRES_IN: "7d",
    });

    const userId = "550e8400-e29b-41d4-a716-446655440000";
    const initial = await service.issueAuthTokens({
      userId,
      role: UserRole.USER,
    });

    const verified = await service.verifyRefreshToken(initial.refreshToken);
    expect(verified.status).toBe("VALID");
    if (verified.status === "VALID") {
      expect(verified.claims.userId).toBe(userId);
      expect(verified.claims.familyId).toBe(initial.familyId);
      expect(verified.claims.refreshTokenHash).toBe(initial.refreshTokenHash);
      expect(verified.claims.tokenId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(typeof verified.claims.issuedAtMs).toBe("number");
    }

    const forcedFuture = await service.issueAuthTokens({
      userId,
      role: UserRole.USER,
      minIssuedAtMs: Date.now() + 60_000,
    });
    const verifiedFuture = await service.verifyAccessToken(
      forcedFuture.accessToken,
    );
    expect(verifiedFuture.status).toBe("VALID");
    if (verifiedFuture.status === "VALID") {
      expect(verifiedFuture.claims.issuedAtMs).toBeGreaterThanOrEqual(
        Date.now() + 50_000,
      );
    }
    expect(service.getAccessTokenTtlSeconds()).toBe(900);

    const rotated = await service.rotateAuthTokens({
      userId,
      role: UserRole.ADMIN,
      familyId: initial.familyId,
    });
    expect(rotated.familyId).toBe(initial.familyId);
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);
    expect(rotated.refreshTokenHash).not.toBe(initial.refreshTokenHash);

    const rotatedAccess = await jwtSigner.verifyAsync<{
      sub: string;
      role: string;
    }>(rotated.accessToken, { secret: validAccessSecret });
    expect(rotatedAccess.role).toBe(UserRole.ADMIN);

    await expect(
      service.verifyRefreshToken(initial.accessToken),
    ).resolves.toEqual({ status: "INVALID" });

    const wrongSecretToken = await jwtSigner.signAsync(
      {
        sub: userId,
        fid: initial.familyId,
        jti: "660e8400-e29b-41d4-a716-446655440000",
        type: "refresh",
      },
      { secret: "different-signing-secret-minimum-32-characters-long" },
    );
    await expect(service.verifyRefreshToken(wrongSecretToken)).resolves.toEqual(
      { status: "INVALID" },
    );

    const expiredToken = await jwtSigner.signAsync(
      {
        sub: userId,
        fid: initial.familyId,
        jti: "660e8400-e29b-41d4-a716-446655440000",
        type: "refresh",
      },
      { secret: validRefreshSecret, expiresIn: -10 },
    );
    await expect(service.verifyRefreshToken(expiredToken)).resolves.toEqual({
      status: "INVALID",
    });

    const missingClaimsToken = await jwtSigner.signAsync(
      {
        sub: "not-a-uuid",
        fid: initial.familyId,
        type: "refresh",
      },
      { secret: validRefreshSecret, expiresIn: "7d" },
    );
    await expect(
      service.verifyRefreshToken(missingClaimsToken),
    ).resolves.toEqual({ status: "INVALID" });
  });

  it("verifies valid access JWTs and rejects invalid signature, expired tokens, refresh tokens, and missing claims", async () => {
    const jwtSigner = new JwtService();
    const service = createService({
      NODE_ENV: "development",
      JWT_ACCESS_SECRET: validAccessSecret,
      JWT_REFRESH_SECRET: validRefreshSecret,
      JWT_ACCESS_EXPIRES_IN: "15m",
      JWT_REFRESH_EXPIRES_IN: "7d",
    });

    const userId = "550e8400-e29b-41d4-a716-446655440000";
    const issued = await service.issueAuthTokens({
      userId,
      role: UserRole.ADMIN,
    });

    const verified = await service.verifyAccessToken(issued.accessToken);
    expect(verified.status).toBe("VALID");
    if (verified.status === "VALID") {
      expect(verified.claims.userId).toBe(userId);
      expect(verified.claims.role).toBe(UserRole.ADMIN);
      expect(verified.claims.tokenId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(typeof verified.claims.issuedAtMs).toBe("number");
    }

    const forcedFuture = await service.issueAuthTokens({
      userId,
      role: UserRole.USER,
      minIssuedAtMs: Date.now() + 60_000,
    });
    const verifiedFuture = await service.verifyAccessToken(
      forcedFuture.accessToken,
    );
    expect(verifiedFuture.status).toBe("VALID");
    if (verifiedFuture.status === "VALID") {
      expect(verifiedFuture.claims.issuedAtMs).toBeGreaterThanOrEqual(
        Date.now() + 50_000,
      );
    }

    // Refresh token must never be accepted as access token
    await expect(
      service.verifyAccessToken(issued.refreshToken),
    ).resolves.toEqual({ status: "INVALID" });

    // Even a token signed with JWT_ACCESS_SECRET that claims type="refresh" or includes fid must be rejected
    const forgedRefreshInAccessSecret = await jwtSigner.signAsync(
      {
        sub: userId,
        role: UserRole.USER,
        jti: "660e8400-e29b-41d4-a716-446655440000",
        fid: "770e8400-e29b-41d4-a716-446655440000",
        type: "refresh",
      },
      { secret: validAccessSecret, expiresIn: "15m" },
    );
    await expect(
      service.verifyAccessToken(forgedRefreshInAccessSecret),
    ).resolves.toEqual({ status: "INVALID" });

    const wrongSignature = await jwtSigner.signAsync(
      {
        sub: userId,
        role: UserRole.USER,
        jti: "660e8400-e29b-41d4-a716-446655440000",
      },
      { secret: "different-access-secret-minimum-32-characters-long" },
    );
    await expect(service.verifyAccessToken(wrongSignature)).resolves.toEqual({
      status: "INVALID",
    });

    const expiredAccess = await jwtSigner.signAsync(
      {
        sub: userId,
        role: UserRole.USER,
        jti: "660e8400-e29b-41d4-a716-446655440000",
      },
      { secret: validAccessSecret, expiresIn: -10 },
    );
    await expect(service.verifyAccessToken(expiredAccess)).resolves.toEqual({
      status: "INVALID",
    });

    const missingClaims = await jwtSigner.signAsync(
      {
        sub: userId,
        role: "UNKNOWN_ROLE",
      },
      { secret: validAccessSecret, expiresIn: "15m" },
    );
    await expect(service.verifyAccessToken(missingClaims)).resolves.toEqual({
      status: "INVALID",
    });
  });
});
