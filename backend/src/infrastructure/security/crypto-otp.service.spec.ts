import { ConfigService } from "@nestjs/config";
import { createHmac } from "node:crypto";
import { CryptoOtpService } from "./crypto-otp.service";

const VALID_HEX_SECRET =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const ALTERNATE_HEX_SECRET =
  "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

describe("CryptoOtpService", () => {
  const createConfig = (
    secret?: string,
    nodeEnv: string | undefined = "development",
  ): ConfigService =>
    ({
      get: jest.fn((key: string) => {
        if (key === "OTP_HMAC_SECRET") {
          return secret;
        }
        if (key === "NODE_ENV") {
          return nodeEnv;
        }
        return undefined;
      }),
    }) as unknown as ConfigService;

  it("initializes cleanly with a valid 64-character hexadecimal secret outside test mode", () => {
    const service = new CryptoOtpService(
      createConfig(VALID_HEX_SECRET.toUpperCase(), "development"),
    );

    expect(() => service.onModuleInit()).not.toThrow();
  });

  it("fails startup outside test mode when OTP_HMAC_SECRET is missing", () => {
    const service = new CryptoOtpService(
      createConfig(undefined, "development"),
    );

    expect(() => service.onModuleInit()).toThrow(
      "OTP_HMAC_SECRET environment variable is required.",
    );
  });

  it("fails startup outside test mode when OTP_HMAC_SECRET is empty or whitespace", () => {
    const emptyService = new CryptoOtpService(createConfig("", "production"));
    const whitespaceService = new CryptoOtpService(
      createConfig("   ", "development"),
    );

    expect(() => emptyService.onModuleInit()).toThrow(
      "OTP_HMAC_SECRET environment variable is required.",
    );
    expect(() => whitespaceService.onModuleInit()).toThrow(
      "OTP_HMAC_SECRET environment variable is required.",
    );
    expect(() => whitespaceService.hashOtp("123456")).toThrow(
      "OTP_HMAC_SECRET environment variable is required.",
    );
  });

  it.each([
    ["too short", "abcd1234"],
    ["63 hex chars", "a".repeat(63)],
    ["65 hex chars", "a".repeat(65)],
    ["non-hex characters", "g".repeat(64)],
    ["leading/trailing whitespace", ` ${VALID_HEX_SECRET}`],
  ])(
    "fails startup outside test mode when OTP_HMAC_SECRET has invalid format (%s)",
    (_label, invalidSecret) => {
      const service = new CryptoOtpService(
        createConfig(invalidSecret, "development"),
      );

      expect(() => service.onModuleInit()).toThrow(
        "OTP_HMAC_SECRET must be a valid 64-character hexadecimal string.",
      );
    },
  );

  it("allows startup in test mode without requiring a development secret", () => {
    const service = new CryptoOtpService(createConfig(undefined, "test"));

    expect(() => service.onModuleInit()).not.toThrow();

    const testSecretService = new CryptoOtpService(
      createConfig("test-otp-hmac-secret", "test"),
    );
    expect(() => testSecretService.onModuleInit()).not.toThrow();
    expect(testSecretService.hashOtp("123456")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("generates 6-digit numeric OTPs and consistent keyed HMAC-SHA256 hashes", () => {
    const serviceA = new CryptoOtpService(
      createConfig(VALID_HEX_SECRET, "development"),
    );
    const serviceB = new CryptoOtpService(
      createConfig(ALTERNATE_HEX_SECRET, "development"),
    );

    const otp = serviceA.generateOtp();
    expect(otp).toMatch(/^\d{6}$/);

    const hashA1 = serviceA.hashOtp(otp);
    const hashA2 = serviceA.hashOtp(otp);
    const expectedHmac = createHmac("sha256", VALID_HEX_SECRET)
      .update(otp)
      .digest("hex");
    const hashB = serviceB.hashOtp(otp);

    expect(hashA1).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA1).toBe(expectedHmac);
    expect(hashA1).toBe(hashA2);
    expect(hashA1).not.toBe(otp);
    expect(hashB).not.toBe(hashA1);

    const token = serviceA.generateOpaqueToken();
    const tokenHash = serviceA.hashToken(token);
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHash).not.toBe(token);
  });

  it("never exposes secret values in thrown errors or logs", () => {
    const leakedCandidate = "SENSITIVE_INVALID_SECRET_VALUE_999";
    const service = new CryptoOtpService(
      createConfig(leakedCandidate, "development"),
    );
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const consoleLogSpy = jest
      .spyOn(console, "log")
      .mockImplementation(() => undefined);

    try {
      let caughtMessage = "";
      try {
        service.onModuleInit();
      } catch (error: unknown) {
        caughtMessage = error instanceof Error ? error.message : String(error);
      }

      expect(caughtMessage).toBe(
        "OTP_HMAC_SECRET must be a valid 64-character hexadecimal string.",
      );
      expect(caughtMessage).not.toContain(leakedCandidate);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(consoleLogSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
      consoleLogSpy.mockRestore();
    }
  });
});
