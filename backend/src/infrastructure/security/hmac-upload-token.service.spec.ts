import { ConfigService } from "@nestjs/config";
import { HmacUploadTokenService } from "./hmac-upload-token.service";

describe("HmacUploadTokenService", () => {
  let configValues: Record<string, string | undefined>;
  let service: HmacUploadTokenService;

  beforeEach(() => {
    configValues = {
      NODE_ENV: "development",
      UPLOAD_TOKEN_SECRET:
        "upload-token-secret-minimum-32-characters-long-9999",
    };

    service = new HmacUploadTokenService({
      get: (key: string) => configValues[key],
    } as unknown as ConfigService);
  });

  it("generates UUID object IDs and signs/verifies upload tokens with unique jti claims", () => {
    const id = service.generateObjectId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );

    const token1 = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: `staging/users/user-1/${id}.webp`,
      contentType: "image/webp",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
    });
    const token2 = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: `staging/users/user-1/${id}.webp`,
      contentType: "image/webp",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
    });

    const verified1 = service.verify(token1);
    const verified2 = service.verify(token2);
    expect(verified1).toMatchObject({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: `staging/users/user-1/${id}.webp`,
      contentType: "image/webp",
      maxFileSizeBytes: 5_242_880,
    });
    expect(verified1?.jti).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(verified1?.jti).not.toBe(verified2?.jti);
  });

  it("rejects tampered, malformed, and expired tokens", () => {
    const token = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: "staging/users/user-1/obj.jpg",
      contentType: "image/jpeg",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
    });

    const [payload, signature] = token.split(".");
    const tamperedSig = `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
    expect(service.verify(`${payload}.${tamperedSig}`)).toBeNull();
    expect(service.verify("not-a-valid-token")).toBeNull();

    const expiredToken = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: "staging/users/user-1/obj.jpg",
      contentType: "image/jpeg",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: -5,
    });
    expect(service.verify(expiredToken)).toBeNull();
  });

  it("supports zero-downtime key rotation via UPLOAD_TOKEN_PREVIOUS_SECRET", () => {
    const oldToken = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: "staging/users/user-1/obj.png",
      contentType: "image/png",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
    });

    configValues.UPLOAD_TOKEN_PREVIOUS_SECRET =
      configValues.UPLOAD_TOKEN_SECRET;
    configValues.UPLOAD_TOKEN_SECRET =
      "rotated-new-upload-token-secret-minimum-32-chars-7777";

    expect(service.verify(oldToken)?.userId).toBe("user-1");

    const newToken = service.sign({
      userId: "user-1",
      purpose: "USER_PROFILE_IMAGE",
      objectKey: "staging/users/user-1/obj2.png",
      contentType: "image/png",
      maxFileSizeBytes: 5_242_880,
      expiresInSeconds: 300,
    });
    expect(service.verify(newToken)?.userId).toBe("user-1");
  });

  it("requires dedicated >=32 char UPLOAD_TOKEN_SECRET outside tests (no OTP/JWT fallback) and fails loudly on startup/verify", () => {
    delete configValues.UPLOAD_TOKEN_SECRET;
    configValues.OTP_HMAC_SECRET =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    configValues.JWT_ACCESS_SECRET =
      "jwt-access-secret-minimum-32-characters-long-1111";

    expect(() => service.onModuleInit()).toThrow(
      "UPLOAD_TOKEN_SECRET environment variable is required.",
    );
    expect(() =>
      service.sign({
        userId: "user-2",
        purpose: "USER_PROFILE_IMAGE",
        objectKey: "staging/users/user-2/obj.png",
        contentType: "image/png",
        maxFileSizeBytes: 5_242_880,
        expiresInSeconds: 300,
      }),
    ).toThrow("UPLOAD_TOKEN_SECRET environment variable is required.");
    expect(() => service.verify("a.b")).toThrow(
      "UPLOAD_TOKEN_SECRET environment variable is required.",
    );

    configValues.UPLOAD_TOKEN_SECRET = "too-short-secret";
    expect(() => service.onModuleInit()).toThrow(
      "UPLOAD_TOKEN_SECRET must be at least 32 characters.",
    );
    expect(() => service.verify("a.b")).toThrow(
      "UPLOAD_TOKEN_SECRET must be at least 32 characters.",
    );
  });
});
