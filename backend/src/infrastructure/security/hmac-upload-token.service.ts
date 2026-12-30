import { Injectable, OnModuleInit, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type {
  IUploadTokenService,
  SignUploadTokenInput,
  VerifiedUploadTokenClaims,
} from "../../application/interfaces/upload-token-service.interface";
import { UPLOAD_PURPOSES } from "../../application/uploads/upload-policy";

const MINIMUM_UPLOAD_SECRET_LENGTH = 32;

@Injectable()
export class HmacUploadTokenService
  implements IUploadTokenService, OnModuleInit
{
  constructor(@Optional() private readonly configService?: ConfigService) {}

  onModuleInit(): void {
    if (this.configService?.get<string>("NODE_ENV") === "test") {
      return;
    }

    this.#resolveVerificationKeys();
  }

  generateObjectId(): string {
    return randomUUID();
  }

  sign(input: SignUploadTokenInput): string {
    const key = this.#resolvePrimaryKey();
    const claims: VerifiedUploadTokenClaims = {
      jti: randomUUID(),
      userId: input.userId,
      purpose: input.purpose,
      objectKey: input.objectKey,
      contentType: input.contentType,
      maxFileSizeBytes: input.maxFileSizeBytes,
      expiresAtEpochSeconds:
        Math.floor(Date.now() / 1000) + input.expiresInSeconds,
      ...(input.clubId !== undefined ? { clubId: input.clubId } : {}),
    };

    const payload = Buffer.from(JSON.stringify(claims), "utf8").toString(
      "base64url",
    );
    const signature = createHmac("sha256", key)
      .update(payload)
      .digest("base64url");

    return `${payload}.${signature}`;
  }

  verify(token: string): VerifiedUploadTokenClaims | null {
    // Resolve keys before catching token parse errors so misconfiguration never masquerades as 403.
    const verificationKeys = this.#resolveVerificationKeys();

    const parts = token.split(".");
    if (parts.length !== 2) {
      return null;
    }

    const [payload, signature] = parts;
    if (!payload || !signature) {
      return null;
    }

    const actualBuf = Buffer.from(signature, "utf8");
    const matched = verificationKeys.some((key) => {
      const expectedSignature = createHmac("sha256", key)
        .update(payload)
        .digest("base64url");
      const expectedBuf = Buffer.from(expectedSignature, "utf8");
      return (
        actualBuf.length === expectedBuf.length &&
        timingSafeEqual(actualBuf, expectedBuf)
      );
    });

    if (!matched) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8"),
      ) as Partial<VerifiedUploadTokenClaims>;

      if (
        typeof parsed.jti !== "string" ||
        parsed.jti.trim().length === 0 ||
        typeof parsed.userId !== "string" ||
        typeof parsed.objectKey !== "string" ||
        typeof parsed.contentType !== "string" ||
        typeof parsed.maxFileSizeBytes !== "number" ||
        typeof parsed.expiresAtEpochSeconds !== "number" ||
        typeof parsed.purpose !== "string" ||
        !(UPLOAD_PURPOSES as readonly string[]).includes(parsed.purpose) ||
        (parsed.clubId !== undefined &&
          (typeof parsed.clubId !== "string" ||
            parsed.clubId.trim().length === 0))
      ) {
        return null;
      }

      if (parsed.expiresAtEpochSeconds <= Math.floor(Date.now() / 1000)) {
        return null;
      }

      return parsed as VerifiedUploadTokenClaims;
    } catch {
      return null;
    }
  }

  #deriveKey(secret: string): Buffer {
    return createHash("sha256")
      .update(`trytrial:upload-intent:v1:${secret}`)
      .digest();
  }

  #resolvePrimaryKey(): Buffer {
    const primary = this.configService
      ?.get<string>("UPLOAD_TOKEN_SECRET")
      ?.trim();
    if (primary) {
      if (primary.length < MINIMUM_UPLOAD_SECRET_LENGTH) {
        throw new Error(
          `UPLOAD_TOKEN_SECRET must be at least ${MINIMUM_UPLOAD_SECRET_LENGTH} characters.`,
        );
      }
      return this.#deriveKey(primary);
    }

    if (this.configService?.get<string>("NODE_ENV") === "test") {
      return this.#deriveKey("test-only-upload-token-fallback-secret-0001");
    }

    throw new Error("UPLOAD_TOKEN_SECRET environment variable is required.");
  }

  #resolveVerificationKeys(): Buffer[] {
    const keys = [this.#resolvePrimaryKey()];

    const previous = this.configService
      ?.get<string>("UPLOAD_TOKEN_PREVIOUS_SECRET")
      ?.trim();
    if (previous) {
      if (previous.length < MINIMUM_UPLOAD_SECRET_LENGTH) {
        throw new Error(
          `UPLOAD_TOKEN_PREVIOUS_SECRET must be at least ${MINIMUM_UPLOAD_SECRET_LENGTH} characters when configured.`,
        );
      }
      keys.push(this.#deriveKey(previous));
    }

    return keys;
  }
}
