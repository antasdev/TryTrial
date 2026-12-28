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
