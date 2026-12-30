export const IMAGE_VALIDATOR = Symbol("IMAGE_VALIDATOR");

export interface ImageValidationConstraints {
  allowedMimeTypes: readonly string[];
  maxSizeBytes: number;
  maxWidth: number;
  maxHeight: number;
  maxPixels: number;
  preserveSourceFormat?: boolean;
}

export interface SanitizedImageResult {
  sourceMimeType: "image/jpeg" | "image/png" | "image/webp";
  outputMimeType: "image/webp" | "image/jpeg" | "image/png";
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface IImageValidator {
  validateAndSanitizeProfileImage(
    bytes: Uint8Array,
    constraints: ImageValidationConstraints,
  ): Promise<SanitizedImageResult>;
}
