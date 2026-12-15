import { Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  IssueAuthTokensInput,
  IssuedAuthTokens,
  ITokenService,
  RotateAuthTokensInput,
  VerifyAccessTokenOutcome,
  VerifyRefreshTokenOutcome,
} from "../../application/interfaces/token-service.interface";
import { UserRole } from "../../domain/enums/user-role.enum";

const DEFAULT_ACCESS_EXPIRES_SECONDS = 900;
const DEFAULT_REFRESH_EXPIRES_SECONDS = 604_800;
const MIN_JWT_SECRET_LENGTH = 32;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ValidatedJwtConfig {
  accessSecret: string;
  refreshSecret: string;
  accessExpiresInSeconds: number;
  refreshExpiresInSeconds: number;
}

@Injectable()
export class JwtAuthTokenService implements ITokenService, OnModuleInit {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    if (this.configService.get<string>("NODE_ENV") === "test") {
      return;
    }

    this.getValidatedConfig();
  }

  async issueAuthTokens(
    input: IssueAuthTokensInput,
  ): Promise<IssuedAuthTokens> {
    return this.signTokenPair(
      input.userId,
      input.role,
      randomUUID(),
      input.minIssuedAtMs,
    );
  }

  async rotateAuthTokens(
    input: RotateAuthTokensInput,
  ): Promise<IssuedAuthTokens> {
    return this.signTokenPair(
      input.userId,
      input.role,
      input.familyId,
      input.minIssuedAtMs,
    );
  }

  async verifyAccessToken(
    accessToken: string,
  ): Promise<VerifyAccessTokenOutcome> {
    const config = this.getValidatedConfig();
    const record = await this.verifyJwtPayload(
      accessToken,
      config.accessSecret,
    );
    if (!record) {
      return { status: "INVALID" };
    }

    const parsedRole = this.parseRoleClaim(record.role);
    if (
      record.type !== undefined ||
      record.fid !== undefined ||
      !parsedRole ||
      typeof record.sub !== "string" ||
      typeof record.jti !== "string" ||
      !UUID_PATTERN.test(record.sub) ||
      !UUID_PATTERN.test(record.jti)
    ) {
      return { status: "INVALID" };
    }

    const issuedAtMs = this.resolveIssuedAtMs(record);

    return {
      status: "VALID",
      claims: {
        userId: record.sub,
        role: parsedRole,
        tokenId: record.jti,
        ...(issuedAtMs !== undefined ? { issuedAtMs } : {}),
      },
    };
  }

  async verifyRefreshToken(
    refreshToken: string,
  ): Promise<VerifyRefreshTokenOutcome> {
    const config = this.getValidatedConfig();
    const record = await this.verifyJwtPayload(
      refreshToken,
      config.refreshSecret,
    );
    if (!record) {
      return { status: "INVALID" };
    }

    if (
      record.type !== "refresh" ||
      typeof record.sub !== "string" ||
      typeof record.fid !== "string" ||
      typeof record.jti !== "string" ||
      !UUID_PATTERN.test(record.sub) ||
      !UUID_PATTERN.test(record.fid) ||
      !UUID_PATTERN.test(record.jti)
    ) {
      return { status: "INVALID" };
    }

    const issuedAtMs = this.resolveIssuedAtMs(record);

    return {
      status: "VALID",
      claims: {
        userId: record.sub,
        familyId: record.fid,
        tokenId: record.jti,
        refreshTokenHash: this.hashRefreshToken(
          refreshToken,
          config.refreshSecret,
        ),
        ...(issuedAtMs !== undefined ? { issuedAtMs } : {}),
      },
    };
  }

  private async verifyJwtPayload(
    token: string,
    secret: string,
  ): Promise<Record<string, unknown> | null> {
    let payload: unknown;
    try {
      payload = await this.jwtService.verifyAsync<Record<string, unknown>>(
        token,
        {
          secret,
          algorithms: ["HS256"],
        },
      );
    } catch {
      return null;
    }

    if (typeof payload !== "object" || payload === null) {
      return null;
    }

    return payload as Record<string, unknown>;
  }

  private parseRoleClaim(rawRole: unknown): UserRole | null {
    if (rawRole === UserRole.USER) {
      return UserRole.USER;
    }
    if (rawRole === UserRole.ADMIN) {
      return UserRole.ADMIN;
    }
    return null;
  }

  getAccessTokenTtlSeconds(): number {
    return this.parseDurationSeconds(
      this.configService.get<string>("JWT_ACCESS_EXPIRES_IN"),
      DEFAULT_ACCESS_EXPIRES_SECONDS,
      "JWT_ACCESS_EXPIRES_IN",
    );
  }

  private async signTokenPair(
    userId: string,
    role: IssueAuthTokensInput["role"],
    familyId: string,
    minIssuedAtMs?: number,
  ): Promise<IssuedAuthTokens> {
    const config = this.getValidatedConfig();
    const accessJti = randomUUID();
    const refreshJti = randomUUID();
    const csrfToken = randomBytes(32).toString("base64url");
    const nowMs = Date.now();
    const issuedAtMs =
      typeof minIssuedAtMs === "number" &&
      Number.isFinite(minIssuedAtMs) &&
      minIssuedAtMs > nowMs
        ? minIssuedAtMs
        : nowMs;

    const accessToken = await this.jwtService.signAsync(
      {
        sub: userId,
        role,
        jti: accessJti,
        iatMs: issuedAtMs,
      },
      {
        secret: config.accessSecret,
        expiresIn: config.accessExpiresInSeconds,
      },
    );

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: userId,
        fid: familyId,
        jti: refreshJti,
        type: "refresh",
        iatMs: issuedAtMs,
      },
      {
        secret: config.refreshSecret,
        expiresIn: config.refreshExpiresInSeconds,
      },
    );

    const refreshTokenHash = this.hashRefreshToken(
      refreshToken,
      config.refreshSecret,
    );

    return {
      accessToken,
      accessExpiresInSeconds: config.accessExpiresInSeconds,
      refreshToken,
      refreshTokenHash,
      refreshExpiresInSeconds: config.refreshExpiresInSeconds,
      familyId,
      csrfToken,
      issuedAtMs,
    };
  }

  private resolveIssuedAtMs(
    record: Record<string, unknown>,
  ): number | undefined {
    if (
      typeof record.iatMs === "number" &&
      Number.isFinite(record.iatMs) &&
      record.iatMs > 0
    ) {
      return record.iatMs;
    }

    if (
      typeof record.iat === "number" &&
      Number.isFinite(record.iat) &&
      record.iat > 0
    ) {
      return record.iat * 1000;
    }

    return undefined;
  }

  private hashRefreshToken(refreshToken: string, secret: string): string {
    return createHmac("sha256", secret).update(refreshToken).digest("hex");
  }

  private getValidatedConfig(): ValidatedJwtConfig {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    const accessSecret = this.configService
      .get<string>("JWT_ACCESS_SECRET")
      ?.trim();
    const refreshSecret = this.configService
      .get<string>("JWT_REFRESH_SECRET")
      ?.trim();

    if (!accessSecret) {
      throw new Error("JWT_ACCESS_SECRET environment variable is required.");
    }
    if (!refreshSecret) {
      throw new Error("JWT_REFRESH_SECRET environment variable is required.");
    }

    if (nodeEnv !== "test") {
      if (accessSecret.length < MIN_JWT_SECRET_LENGTH) {
        throw new Error(
          "JWT_ACCESS_SECRET must be at least 32 characters long.",
        );
      }
      if (refreshSecret.length < MIN_JWT_SECRET_LENGTH) {
        throw new Error(
          "JWT_REFRESH_SECRET must be at least 32 characters long.",
        );
      }
    }

    if (accessSecret === refreshSecret) {
      throw new Error(
        "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.",
      );
    }

    const accessExpiresInSeconds = this.parseDurationSeconds(
      this.configService.get<string>("JWT_ACCESS_EXPIRES_IN"),
      DEFAULT_ACCESS_EXPIRES_SECONDS,
      "JWT_ACCESS_EXPIRES_IN",
    );
    const refreshExpiresInSeconds = this.parseDurationSeconds(
      this.configService.get<string>("JWT_REFRESH_EXPIRES_IN"),
      DEFAULT_REFRESH_EXPIRES_SECONDS,
      "JWT_REFRESH_EXPIRES_IN",
    );

    return {
      accessSecret,
      refreshSecret,
      accessExpiresInSeconds,
      refreshExpiresInSeconds,
    };
  }

  private parseDurationSeconds(
    rawValue: string | undefined,
    defaultSeconds: number,
    variableName: string,
  ): number {
    const trimmed = rawValue?.trim();
    if (!trimmed) {
      return defaultSeconds;
    }

    const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
    if (!match) {
      throw new Error(
        `${variableName} must be a valid positive duration (e.g., 15m, 7d).`,
      );
    }

    const amount = Number.parseInt(match[1], 10);
    const unit = (match[2] ?? "s").toLowerCase();
    const multipliers: Record<string, number> = {
      s: 1,
      m: 60,
      h: 3_600,
      d: 86_400,
    };

    const totalSeconds = amount * (multipliers[unit] ?? 1);
    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
      throw new Error(`${variableName} must be greater than zero.`);
    }

    return totalSeconds;
  }
}
