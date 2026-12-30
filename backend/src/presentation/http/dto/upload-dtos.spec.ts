import { PresignUploadRequestSchema } from "./presign-upload-request.dto";
import { UpdateOwnProfileImageRequestSchema } from "./update-own-profile-image-request.dto";

describe("Upload and profile image request schemas", () => {
  it("normalizes and accepts valid PresignUploadRequestSchema payloads", () => {
    const parsed = PresignUploadRequestSchema.parse({
      purpose: "USER_PROFILE_IMAGE",
      contentType: "  IMAGE/WEBP  ",
      fileSize: 2048,
    });

    expect(parsed).toEqual({
      purpose: "USER_PROFILE_IMAGE",
      contentType: "image/webp",
      fileSize: 2048,
    });

    const clubLogo = PresignUploadRequestSchema.parse({
      purpose: "CLUB_LOGO",
      contentType: "image/png",
      fileSize: 1024,
      clubId: "550E8400-E29B-41D4-A716-446655440000",
    });
    expect(clubLogo).toEqual({
      purpose: "CLUB_LOGO",
      contentType: "image/png",
      fileSize: 1024,
      clubId: "550e8400-e29b-41d4-a716-446655440000",
    });

    expect(
      PresignUploadRequestSchema.safeParse({
        purpose: "MANAGER_PROOF_DOCUMENT",
        contentType: "application/pdf",
        fileSize: 2048,
        clubId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
    ).toBe(false);
  });

  it("rejects unknown fields or invalid types on PresignUploadRequestSchema", () => {
    expect(
      PresignUploadRequestSchema.safeParse({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 1024,
        extra: "nope",
      }).success,
    ).toBe(false);

    expect(
      PresignUploadRequestSchema.safeParse({
        purpose: "INVALID",
        contentType: "image/jpeg",
        fileSize: 1024,
      }).success,
    ).toBe(false);

    expect(
      PresignUploadRequestSchema.safeParse({
        purpose: "USER_PROFILE_IMAGE",
        contentType: "image/jpeg",
        fileSize: 0,
      }).success,
    ).toBe(false);
  });

  it("validates UpdateOwnProfileImageRequestSchema strictly", () => {
    const valid = UpdateOwnProfileImageRequestSchema.parse({
      objectKey: "  public/users/u1/obj.webp  ",
      uploadToken: "  token.sig  ",
    });

    expect(valid).toEqual({
      objectKey: "public/users/u1/obj.webp",
      uploadToken: "token.sig",
    });

    expect(
      UpdateOwnProfileImageRequestSchema.safeParse({
        objectKey: "public/users/u1/obj.webp",
        uploadToken: "token.sig",
        userId: "tampered",
      }).success,
    ).toBe(false);
  });
});
