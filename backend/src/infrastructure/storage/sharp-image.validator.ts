import { Injectable } from "@nestjs/common";
import sharp from "sharp";
import type {
  IImageValidator,
  ImageValidationConstraints,
  SanitizedImageResult,
} from "../../application/interfaces/image-validator.interface";
import type { ProfileImageMimeType } from "../../application/uploads/upload-policy";
import { FileValidationFailedException } from "../../domain/exceptions/domain.exception";

const SHARP_FORMAT_TO_MIME: Record<string, ProfileImageMimeType> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const WEBP_OUTPUT_QUALITY = 85;

@Injectable()
export class SharpImageValidator implements IImageValidator {
  async validateAndSanitizeProfileImage(
    bytes: Uint8Array,
    constraints: ImageValidationConstraints,
  ): Promise<SanitizedImageResult> {
    if (bytes.byteLength < 1 || bytes.byteLength > constraints.maxSizeBytes) {
      throw new FileValidationFailedException(
        "Uploaded image size is outside the permitted limit.",
      );
    }

    const magicMime = this.#detectMagicMimeType(bytes);
    if (!magicMime || !constraints.allowedMimeTypes.includes(magicMime)) {
      throw new FileValidationFailedException(
        "Uploaded file content does not match a permitted JPEG, PNG, or WebP image.",
      );
    }

    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    try {
      const pipeline = sharp(buffer, {
        limitInputPixels: constraints.maxPixels,
        failOn: "error",
      });

      const metadata = await pipeline.metadata();
      const detectedMime = metadata.format
        ? SHARP_FORMAT_TO_MIME[metadata.format]
        : undefined;

      if (!detectedMime || detectedMime !== magicMime) {
        throw new FileValidationFailedException(
          "Uploaded file format could not be verified as a valid image.",
        );
      }

      if (metadata.pages !== undefined && metadata.pages > 1) {
        throw new FileValidationFailedException(
          "Animated or multi-page images are not permitted for profile images.",
        );
      }

      const width = metadata.width ?? 0;
      const height = metadata.height ?? 0;

      if (
        width < 1 ||
        height < 1 ||
        width > constraints.maxWidth ||
        height > constraints.maxHeight ||
        width * height > constraints.maxPixels
      ) {
        throw new FileValidationFailedException(
          `Image dimensions must be within ${constraints.maxWidth}x${constraints.maxHeight} pixels.`,
        );
      }

      // Apply EXIF orientation and re-encode to the target format using the same pipeline, stripping EXIF/XMP/IPTC/ICC metadata.
      const encodedPipeline = pipeline.rotate();
      let outputMimeType: SanitizedImageResult["outputMimeType"] = "image/webp";

      if (constraints.preserveSourceFormat && detectedMime === "image/jpeg") {
        outputMimeType = "image/jpeg";
        encodedPipeline.jpeg({ quality: WEBP_OUTPUT_QUALITY });
      } else if (
        constraints.preserveSourceFormat &&
        detectedMime === "image/png"
      ) {
        outputMimeType = "image/png";
        encodedPipeline.png();
      } else {
        encodedPipeline.webp({ quality: WEBP_OUTPUT_QUALITY });
      }

      const sanitized = await encodedPipeline.toBuffer({
        resolveWithObject: true,
      });

      if (
        sanitized.info.width < 1 ||
        sanitized.info.height < 1 ||
        sanitized.info.width > constraints.maxWidth ||
        sanitized.info.height > constraints.maxHeight ||
        sanitized.info.width * sanitized.info.height > constraints.maxPixels
      ) {
        throw new FileValidationFailedException(
          `Sanitized image dimensions must be within ${constraints.maxWidth}x${constraints.maxHeight} pixels.`,
        );
      }

      return {
        sourceMimeType: detectedMime,
        outputMimeType,
        width: sanitized.info.width,
        height: sanitized.info.height,
        bytes: sanitized.data,
      };
    } catch (error) {
      if (error instanceof FileValidationFailedException) {
        throw error;
      }

      throw new FileValidationFailedException(
        "Uploaded image is corrupt, malformed, or exceeds safe decoding limits.",
      );
    }
  }

  #detectMagicMimeType(bytes: Uint8Array): ProfileImageMimeType | null {
    if (
      bytes.byteLength >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    ) {
      return "image/jpeg";
    }

    if (
      bytes.byteLength >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return "image/png";
    }

    if (
      bytes.byteLength >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "image/webp";
    }

    return null;
  }
}
