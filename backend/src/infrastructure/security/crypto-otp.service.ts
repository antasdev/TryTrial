import { Injectable, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { IOtpService } from "../../application/interfaces/otp-service.interface";

const OTP_HMAC_SECRET_PATTERN = /^[0-9a-fA-F]{64}$/;

@Injectable()
export class CryptoOtpService implements IOtpService, OnModuleInit {
  constructor(private readonly configService: ConfigService) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    if (nodeEnv === "test") {
      return;
    }

    this.getValidatedSecret(true);
  }

  generateOtp(): string {
    return randomInt(100000, 1000000).toString();
  }

  generateOpaqueToken(): string {
    return randomBytes(32).toString("base64url");
  }

  hashOtp(otp: string): string {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    const secret = this.getValidatedSecret(nodeEnv !== "test");
    return createHmac("sha256", secret).update(otp).digest("hex");
  }

  hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private getValidatedSecret(requireHexFormat: boolean): string {
    const secret = this.configService.get<string>("OTP_HMAC_SECRET");
    if (typeof secret !== "string" || secret.trim().length === 0) {
      throw new Error("OTP_HMAC_SECRET environment variable is required.");
    }

    if (requireHexFormat && !OTP_HMAC_SECRET_PATTERN.test(secret)) {
      throw new Error(
        "OTP_HMAC_SECRET must be a valid 64-character hexadecimal string.",
      );
    }

    return secret;
  }
}
