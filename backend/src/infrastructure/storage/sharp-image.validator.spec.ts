import sharp from "sharp";
import {
  PROFILE_IMAGE_ALLOWED_MIME_TYPES,
  PROFILE_IMAGE_MAX_BYTES,
  PROFILE_IMAGE_MAX_HEIGHT,
  PROFILE_IMAGE_MAX_PIXELS,
  PROFILE_IMAGE_MAX_WIDTH,
} from "../../application/uploads/upload-policy";
import { FileValidationFailedException } from "../../domain/exceptions/domain.exception";
import { SharpImageValidator } from "./sharp-image.validator";

describe("SharpImageValidator", () => {
  const validator = new SharpImageValidator();

  const defaultConstraints = {
    allowedMimeTypes: PROFILE_IMAGE_ALLOWED_MIME_TYPES,
    maxSizeBytes: PROFILE_IMAGE_MAX_BYTES,
    maxWidth: PROFILE_IMAGE_MAX_WIDTH,
    maxHeight: PROFILE_IMAGE_MAX_HEIGHT,
    maxPixels: PROFILE_IMAGE_MAX_PIXELS,
  };

  it("accepts valid JPEG, PNG, and WebP, strips EXIF/embedded metadata, and outputs sanitized WebP", async () => {
    const png = await sharp({
      create: {
        width: 32,
        height: 24,
        channels: 4,
        background: { r: 10, g: 120, b: 80, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const jpegWithExif = await sharp({
      create: {
        width: 40,
        height: 30,
        channels: 3,
        background: { r: 20, g: 40, b: 200 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Copyright: "Sensitive Camera Owner",
            ImageDescription: "GPS Location Leak",
          },
        },
      })
      .toBuffer();

    const origMeta = await sharp(jpegWithExif).metadata();
    expect(origMeta.exif).toBeDefined();

    const webp = await sharp({
      create: {
        width: 48,
        height: 36,
        channels: 4,
        background: { r: 220, g: 180, b: 20, alpha: 1 },
      },
    })
      .webp()
      .toBuffer();

    const pngResult = await validator.validateAndSanitizeProfileImage(
      png,
      defaultConstraints,
    );
    expect(pngResult).toMatchObject({
      sourceMimeType: "image/png",
      outputMimeType: "image/webp",
      width: 32,
      height: 24,
    });

    const jpegResult = await validator.validateAndSanitizeProfileImage(
      jpegWithExif,
      defaultConstraints,
    );
    expect(jpegResult).toMatchObject({
      sourceMimeType: "image/jpeg",
      outputMimeType: "image/webp",
      width: 40,
      height: 30,
    });

    const sanitizedMeta = await sharp(Buffer.from(jpegResult.bytes)).metadata();
    expect(sanitizedMeta.format).toBe("webp");
    expect(sanitizedMeta.exif).toBeUndefined();
    expect(Buffer.from(jpegResult.bytes).toString("latin1")).not.toContain(
      "Sensitive Camera Owner",
    );

    const webpResult = await validator.validateAndSanitizeProfileImage(
      webp,
      defaultConstraints,
    );
    expect(webpResult).toMatchObject({
      sourceMimeType: "image/webp",
      outputMimeType: "image/webp",
      width: 48,
      height: 36,
    });

    const orientedJpeg = await sharp({
      create: {
        width: 40,
        height: 20,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const orientedResult = await validator.validateAndSanitizeProfileImage(
      orientedJpeg,
      defaultConstraints,
    );
    expect(orientedResult).toMatchObject({
      sourceMimeType: "image/jpeg",
      outputMimeType: "image/webp",
      width: 20,
      height: 40,
    });
  });

  it("rejects non-image payloads, SVG/HTML, and empty buffers", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const pdf = Buffer.from("%PDF-1.7\n");

    await expect(
      validator.validateAndSanitizeProfileImage(
        new Uint8Array(),
        defaultConstraints,
      ),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      validator.validateAndSanitizeProfileImage(svg, defaultConstraints),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      validator.validateAndSanitizeProfileImage(pdf, defaultConstraints),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("rejects truncated/corrupt PNG bytes even when magic bytes match", async () => {
    const validPng = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .png()
      .toBuffer();

    const truncatedPng = validPng.subarray(0, 32);

    await expect(
      validator.validateAndSanitizeProfileImage(
        truncatedPng,
        defaultConstraints,
      ),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("rejects animated/multi-page WebP images", async () => {
    const frame1 = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const frame2 = await sharp({
      create: {
        width: 16,
        height: 16,
        channels: 4,
        background: { r: 0, g: 255, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const twoPageWebp = await sharp([frame1, frame2], {
      join: { animated: true },
    })
      .webp()
      .toBuffer();

    const meta = await sharp(twoPageWebp).metadata();
    expect(meta.pages).toBe(2);

    await expect(
      validator.validateAndSanitizeProfileImage(
        twoPageWebp,
        defaultConstraints,
      ),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("rejects images exceeding maximum width, height, or pixel bounds", async () => {
    const widePng = await sharp({
      create: {
        width: 120,
        height: 10,
        channels: 3,
        background: { r: 0, g: 128, b: 255 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      validator.validateAndSanitizeProfileImage(widePng, {
        ...defaultConstraints,
        maxWidth: 100,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    await expect(
      validator.validateAndSanitizeProfileImage(widePng, {
        ...defaultConstraints,
        maxPixels: 500,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });

  it("preserves sanitized JPEG/PNG output formats when preserveSourceFormat is enabled", async () => {
    const jpegWithExif = await sharp({
      create: {
        width: 24,
        height: 24,
        channels: 3,
        background: { r: 200, g: 50, b: 10 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: { Copyright: "EXIF Should Be Stripped" },
        },
      })
      .toBuffer();

    const sanitized = await validator.validateAndSanitizeProfileImage(
      jpegWithExif,
      {
        ...defaultConstraints,
        preserveSourceFormat: true,
      },
    );

    expect(sanitized.sourceMimeType).toBe("image/jpeg");
    expect(sanitized.outputMimeType).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(sanitized.bytes)).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(sanitized.bytes).toString("latin1")).not.toContain(
      "EXIF Should Be Stripped",
    );
  });
});
