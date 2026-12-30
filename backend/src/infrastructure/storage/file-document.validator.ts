import { Inject, Injectable } from "@nestjs/common";
import {
  IDocumentValidator,
  ValidatedProofDocumentResult,
  ValidateProofDocumentInput,
} from "../../application/interfaces/document-validator.interface";
import {
  IMAGE_VALIDATOR,
  type IImageValidator,
} from "../../application/interfaces/image-validator.interface";
import {
  IMAGE_UPLOAD_MAX_HEIGHT,
  IMAGE_UPLOAD_MAX_PIXELS,
  IMAGE_UPLOAD_MAX_WIDTH,
} from "../../application/uploads/upload-policy";
import { FileValidationFailedException } from "../../domain/exceptions/domain.exception";

const PDF_MAGIC_PREFIX = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-
const MINIMUM_PDF_BYTES = 24;
const PDF_TAIL_SCAN_BYTES = 1024;

@Injectable()
export class FileDocumentValidator implements IDocumentValidator {
  constructor(
    @Inject(IMAGE_VALIDATOR)
    private readonly imageValidator: IImageValidator,
  ) {}

  async validateProofDocument(
    input: ValidateProofDocumentInput,
  ): Promise<ValidatedProofDocumentResult> {
    const { bytes, expectedMimeType, maxSizeBytes } = input;

    if (bytes.byteLength < 1 || bytes.byteLength > maxSizeBytes) {
      throw new FileValidationFailedException(
        "Uploaded proof document size is outside the permitted limit.",
      );
    }

    if (this.#hasPdfMagicHeader(bytes)) {
      if (expectedMimeType !== "application/pdf") {
        throw new FileValidationFailedException(
          "Uploaded PDF content does not match the signed upload content type.",
        );
      }

      this.#assertValidPdfStructure(bytes);
      return {
        mimeType: "application/pdf",
        bytes,
      };
    }

    if (expectedMimeType === "application/pdf") {
      throw new FileValidationFailedException(
        "Uploaded file content does not match a valid PDF document.",
      );
    }

    const sanitized = await this.imageValidator.validateAndSanitizeProfileImage(
      bytes,
      {
        allowedMimeTypes: ["image/jpeg", "image/png"],
        maxSizeBytes,
        maxWidth: IMAGE_UPLOAD_MAX_WIDTH,
        maxHeight: IMAGE_UPLOAD_MAX_HEIGHT,
        maxPixels: IMAGE_UPLOAD_MAX_PIXELS,
        preserveSourceFormat: true,
      },
    );

    if (sanitized.sourceMimeType !== expectedMimeType) {
      throw new FileValidationFailedException(
        "Uploaded proof image content does not match the signed upload content type.",
      );
    }

    return {
      mimeType: expectedMimeType,
      bytes: sanitized.bytes,
    };
  }

  #hasPdfMagicHeader(bytes: Uint8Array): boolean {
    return (
      bytes.byteLength >= PDF_MAGIC_PREFIX.length &&
      PDF_MAGIC_PREFIX.every((byte, index) => bytes[index] === byte)
    );
  }

  #assertValidPdfStructure(bytes: Uint8Array): void {
    if (bytes.byteLength < MINIMUM_PDF_BYTES) {
      throw new FileValidationFailedException(
        "Uploaded PDF document is corrupt or truncated.",
      );
    }

    const header = Buffer.from(
      bytes.subarray(0, Math.min(bytes.byteLength, 16)),
    ).toString("latin1");
    if (!/^%PDF-[12]\.\d/.test(header)) {
      throw new FileValidationFailedException(
        "Uploaded PDF document has an unsupported or malformed header.",
      );
    }

    const tailStart = Math.max(0, bytes.byteLength - PDF_TAIL_SCAN_BYTES);
    const tail = Buffer.from(bytes.subarray(tailStart)).toString("latin1");
    if (!tail.includes("%%EOF")) {
      throw new FileValidationFailedException(
        "Uploaded PDF document is corrupt or missing an EOF marker.",
      );
    }
  }
}
