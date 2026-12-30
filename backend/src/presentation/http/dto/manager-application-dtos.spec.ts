import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import { ManagerApplicationStatus } from "../../../domain/enums/manager-application-status.enum";
import {
  AdminListManagerApplicationsQuerySchema,
  RejectManagerApplicationRequestSchema,
  SubmitManagerApplicationRequestSchema,
} from "./manager-application-dtos";

describe("ManagerApplication DTO schemas", () => {
  it("normalizes valid SubmitManagerApplicationRequestSchema payloads and rejects invalid ones", () => {
    const parsed = SubmitManagerApplicationRequestSchema.parse({
      reason: "  Coach and organizer  ",
      proofDocumentKey: "  staging/manager-proofs/u1/doc.pdf  ",
      proofUploadToken: "  signed.token  ",
      proposedClubName: "  Malabar Strikers FC  ",
      proposedDescription: "  Local grassroots football club  ",
      proposedLocation: "  Calicut Beach  ",
      proposedDistrict: KeralaDistrict.Kozhikode,
      proposedContactEmail: "  Club@Example.COM ",
      proposedContactPhone: " +91 98765 43210 ",
    });

    expect(parsed).toEqual({
      reason: "Coach and organizer",
      proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
      proofUploadToken: "signed.token",
      proposedClubName: "Malabar Strikers FC",
      proposedDescription: "Local grassroots football club",
      proposedLocation: "Calicut Beach",
      proposedDistrict: KeralaDistrict.Kozhikode,
      proposedContactEmail: "club@example.com",
      proposedContactPhone: "+91 98765 43210",
    });

    // Rejects invalid district, invalid phone, missing token, paired logo without token, unknown fields
    for (const invalid of [
      {
        proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
        proofUploadToken: "tok",
        proposedClubName: "FC",
        proposedLocation: "Kochi",
        proposedDistrict: "Mumbai",
      },
      {
        proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
        proofUploadToken: "tok",
        proposedClubName: "Malabar FC",
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        proposedContactPhone: "---",
      },
      {
        proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
        proofUploadToken: "tok",
        proposedClubName: "Malabar FC",
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        proposedLogoKey: "public/clubs/logos/unverified.webp",
      },
      {
        proofDocumentKey: "staging/manager-proofs/u1/doc.pdf",
        proofUploadToken: "tok",
        proposedClubName: "Malabar FC",
        proposedLocation: "Kochi",
        proposedDistrict: KeralaDistrict.Ernakulam,
        status: "APPROVED",
      },
    ]) {
      expect(
        SubmitManagerApplicationRequestSchema.safeParse(invalid).success,
      ).toBe(false);
    }
  });

  it("applies defaults and validates AdminListManagerApplicationsQuerySchema strictly", () => {
    expect(AdminListManagerApplicationsQuerySchema.parse({})).toEqual({
      status: ManagerApplicationStatus.PENDING,
      page: 1,
      limit: 20,
      sortOrder: "asc",
    });

    expect(
      AdminListManagerApplicationsQuerySchema.parse({
        status: ManagerApplicationStatus.REJECTED,
        q: "  Malabar  ",
        page: "2",
        limit: "10",
        sortOrder: "desc",
      }),
    ).toEqual({
      status: ManagerApplicationStatus.REJECTED,
      q: "Malabar",
      page: 2,
      limit: 10,
      sortOrder: "desc",
    });

    for (const invalid of [
      { status: "CANCELLED" },
      { page: "0" },
      { limit: "51" },
      { q: "   " },
      { sortOrder: "random" },
      { extra: "1" },
    ]) {
      expect(
        AdminListManagerApplicationsQuerySchema.safeParse(invalid).success,
      ).toBe(false);
    }
  });

  it("requires non-empty trimmed rejectionReason within 1000 chars", () => {
    expect(
      RejectManagerApplicationRequestSchema.parse({
        rejectionReason: "  Document expired.  ",
      }),
    ).toEqual({ rejectionReason: "Document expired." });

    for (const invalid of [
      {},
      { rejectionReason: "   " },
      { rejectionReason: "a".repeat(1001) },
      { rejectionReason: "valid", extra: true },
    ]) {
      expect(
        RejectManagerApplicationRequestSchema.safeParse(invalid).success,
      ).toBe(false);
    }
  });
});
