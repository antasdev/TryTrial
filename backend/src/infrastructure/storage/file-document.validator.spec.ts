import sharp from "sharp";
import { FileValidationFailedException } from "../../domain/exceptions/domain.exception";
import { FileDocumentValidator } from "./file-document.validator";
import { SharpImageValidator } from "./sharp-image.validator";

function buildValidMinimalPdf(): Uint8Array {
  return Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
    "latin1",
  );
}

describe("FileDocumentValidator", () => {
  it("accepts a valid PDF without passing PDF bytes to the image validator", async () => {
    const spyImageValidator = {
      validateAndSanitizeProfileImage: jest.fn(),
    };
    const validator = new FileDocumentValidator(spyImageValidator);
    const pdfBytes = buildValidMinimalPdf();

    const result = await validator.validateProofDocument({
      bytes: pdfBytes,
      expectedMimeType: "application/pdf",
      maxSizeBytes: 10 * 1024 * 1024,
    });

    expect(result.mimeType).toBe("application/pdf");
    expect(Buffer.from(result.bytes)).toEqual(Buffer.from(pdfBytes));
    expect(
      spyImageValidator.validateAndSanitizeProfileImage,
    ).not.toHaveBeenCalled();
  });

  it("validates and strips EXIF metadata from JPEG and PNG proof images", async () => {
    const validator = new FileDocumentValidator(new SharpImageValidator());

    const jpegWithExif = await sharp({
      create: {
        width: 40,
        height: 30,
        channels: 3,
        background: { r: 20, g: 80, b: 140 },
      },
    })
      .jpeg()
      .withMetadata({
        exif: {
          IFD0: {
            Copyright: "Manager Camera Privacy Leak",
          },
        },
      })
      .toBuffer();

    const jpegResult = await validator.validateProofDocument({
      bytes: jpegWithExif,
      expectedMimeType: "image/jpeg",
      maxSizeBytes: 10 * 1024 * 1024,
    });
    expect(jpegResult.mimeType).toBe("image/jpeg");
    expect(
      Buffer.from(jpegResult.bytes).toString("latin1"),
    ).not.toContain("Manager Camera Privacy Leak");
    const jpegMeta = await sharp(Buffer.from(jpegResult.bytes)).metadata();
    expect(jpegMeta.format).toBe("jpeg");
    expect(jpegMeta.exif).toBeUndefined();

    const png = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const pngResult = await validator.validateProofDocument({
      bytes: png,
      expectedMimeType: "image/png",
      maxSizeBytes: 10 * 1024 * 1024,
    });
    expect(pngResult.mimeType).toBe("image/png");
    const pngMeta = await sharp(Buffer.from(pngResult.bytes)).metadata();
    expect(pngMeta.format).toBe("png");
  });

  it("rejects corrupt PDFs, spoofed MIME types, empty payloads, and oversized proofs", async () => {
    const validator = new FileDocumentValidator(new SharpImageValidator());

    // Missing %%EOF
    await expect(
      validator.validateProofDocument({
        bytes: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "latin1"),
        expectedMimeType: "application/pdf",
        maxSizeBytes: 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Invalid PDF header
    await expect(
      validator.validateProofDocument({
        bytes: Buffer.from("%PDF-invalid\nsomething%%EOF", "latin1"),
        expectedMimeType: "application/pdf",
        maxSizeBytes: 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Plain HTML masquerading as PDF
    await expect(
      validator.validateProofDocument({
        bytes: Buffer.from("<html><script>alert(1)</script></html>", "utf8"),
        expectedMimeType: "application/pdf",
        maxSizeBytes: 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Valid PDF claiming to be PNG
    await expect(
      validator.validateProofDocument({
        bytes: buildValidMinimalPdf(),
        expectedMimeType: "image/png",
        maxSizeBytes: 1024 * 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Exceeding maxSizeBytes
    await expect(
      validator.validateProofDocument({
        bytes: buildValidMinimalPdf(),
        expectedMimeType: "application/pdf",
        maxSizeBytes: 10,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);

    // Empty bytes
    await expect(
      validator.validateProofDocument({
        bytes: Uint8Array.from([]),
        expectedMimeType: "application/pdf",
        maxSizeBytes: 1024,
      }),
    ).rejects.toBeInstanceOf(FileValidationFailedException);
  });
});

