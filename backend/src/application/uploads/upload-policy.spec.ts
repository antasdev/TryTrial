import {
  buildFinalClubMediaObjectKey,
  buildFinalManagerProofObjectKey,
  buildStagingClubMediaObjectKey,
  buildStagingManagerProofObjectKey,
  isManagedClubMediaKey,
  isPrivateManagerProofKey,
  isUserOwnedPrivateManagerProofKey,
  isUserOwnedStagingClubMediaKey,
  isUserOwnedStagingManagerProofKey,
  MANAGER_PROOF_MAX_BYTES,
  PROFILE_IMAGE_MAX_BYTES,
  resolvePublicMediaUrl,
  UPLOAD_PURPOSE_POLICIES,
  UPLOAD_PURPOSES,
} from "./upload-policy";

describe("upload-policy", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const otherUserId = "660e8400-e29b-41d4-a716-446655440001";
  const objectId = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

  it("defines policies for all approved upload purposes", () => {
    expect(UPLOAD_PURPOSES).toEqual([
      "USER_PROFILE_IMAGE",
      "MANAGER_PROOF_DOCUMENT",
      "CLUB_LOGO",
      "CLUB_COVER_IMAGE",
    ]);

    expect(UPLOAD_PURPOSE_POLICIES.MANAGER_PROOF_DOCUMENT).toEqual({
      allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png"],
      maxFileSizeBytes: MANAGER_PROOF_MAX_BYTES,
      maxSizeLabel: "10 MB",
    });

    expect(UPLOAD_PURPOSE_POLICIES.CLUB_LOGO.maxFileSizeBytes).toBe(
      PROFILE_IMAGE_MAX_BYTES,
    );
    expect(UPLOAD_PURPOSE_POLICIES.CLUB_COVER_IMAGE.allowedMimeTypes).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });

  it("builds and validates manager proof staging and private object keys", () => {
    const stagingPdf = buildStagingManagerProofObjectKey(
      userId,
      objectId,
      "application/pdf",
    );
    expect(stagingPdf).toBe(`staging/manager-proofs/${userId}/${objectId}.pdf`);
    expect(isUserOwnedStagingManagerProofKey(userId, stagingPdf)).toBe(true);
    expect(isUserOwnedStagingManagerProofKey(otherUserId, stagingPdf)).toBe(
      false,
    );
    expect(
      isUserOwnedStagingManagerProofKey(
        userId,
        `staging/manager-proofs/${userId}/../evil.pdf`,
      ),
    ).toBe(false);

    const finalProof = buildFinalManagerProofObjectKey(
      userId,
      objectId,
      "application/pdf",
    );
    expect(finalProof).toBe(`private/manager-proofs/${userId}/${objectId}.pdf`);
    expect(isPrivateManagerProofKey(finalProof)).toBe(true);
    expect(isUserOwnedPrivateManagerProofKey(userId, finalProof)).toBe(true);
    expect(isUserOwnedPrivateManagerProofKey(otherUserId, finalProof)).toBe(
      false,
    );
    expect(isPrivateManagerProofKey("public/clubs/logos/x.webp")).toBe(false);
  });

  it("builds and validates club logo/cover staging and public keys", () => {
    const stagingLogo = buildStagingClubMediaObjectKey(
      userId,
      "CLUB_LOGO",
      objectId,
      "image/png",
    );
    const stagingCover = buildStagingClubMediaObjectKey(
      userId,
      "CLUB_COVER_IMAGE",
      objectId,
      "image/jpeg",
    );

    expect(stagingLogo).toBe(`staging/users/${userId}/club-logos/${objectId}.png`);
    expect(stagingCover).toBe(
      `staging/users/${userId}/club-covers/${objectId}.jpg`,
    );
    expect(
      isUserOwnedStagingClubMediaKey(userId, "CLUB_LOGO", stagingLogo),
    ).toBe(true);
    expect(
      isUserOwnedStagingClubMediaKey(userId, "CLUB_COVER_IMAGE", stagingLogo),
    ).toBe(false);

    const finalLogo = buildFinalClubMediaObjectKey("CLUB_LOGO", objectId);
    const finalCover = buildFinalClubMediaObjectKey(
      "CLUB_COVER_IMAGE",
      objectId,
    );
    expect(finalLogo).toBe(`public/clubs/logos/${objectId}.webp`);
    expect(finalCover).toBe(`public/clubs/covers/${objectId}.webp`);
    expect(isManagedClubMediaKey("CLUB_LOGO", finalLogo)).toBe(true);
    expect(isManagedClubMediaKey("CLUB_COVER_IMAGE", finalCover)).toBe(true);
    expect(isManagedClubMediaKey("CLUB_LOGO", finalCover)).toBe(false);
  });

  it("never exposes private or staging keys through resolvePublicMediaUrl", () => {
    expect(
      resolvePublicMediaUrl(
        `private/manager-proofs/${userId}/${objectId}.pdf`,
        "https://cdn.trytrial.dev",
      ),
    ).toBeNull();
    expect(
      resolvePublicMediaUrl(
        `staging/manager-proofs/${userId}/${objectId}.pdf`,
        "https://cdn.trytrial.dev",
      ),
    ).toBeNull();
    expect(
      resolvePublicMediaUrl(
        `public/clubs/logos/${objectId}.webp`,
        "https://cdn.trytrial.dev/",
      ),
    ).toBe(`https://cdn.trytrial.dev/public/clubs/logos/${objectId}.webp`);
  });
});

