import type { ManagerProofMimeType } from "../uploads/upload-policy";

export const DOCUMENT_VALIDATOR = Symbol("DOCUMENT_VALIDATOR");

export interface ValidateProofDocumentInput {
  bytes: Uint8Array;
  expectedMimeType: ManagerProofMimeType;
  maxSizeBytes: number;
}

export interface ValidatedProofDocumentResult {
  mimeType: ManagerProofMimeType;
  bytes: Uint8Array;
}

export interface IDocumentValidator {
  validateProofDocument(
    input: ValidateProofDocumentInput,
  ): Promise<ValidatedProofDocumentResult>;
}

