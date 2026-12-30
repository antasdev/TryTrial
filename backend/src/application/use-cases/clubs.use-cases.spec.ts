import { ClubMembershipRole } from "../../domain/enums/club-membership-role.enum";
import { ClubMembershipStatus } from "../../domain/enums/club-membership-status.enum";
import { ClubStatus } from "../../domain/enums/club-status.enum";
import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import {
  ClubNameExistsInDistrictException,
  ManagerApprovalRequiredException,
  ResourceNotFoundException,
  UnauthorizedClubActionException,
  UploadAuthorizationException,
} from "../../domain/exceptions/domain.exception";
import type { IClubRepository } from "../../domain/repositories/club.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IFileStorageService } from "../interfaces/file-storage-service.interface";
import type { ClubMediaStorageService } from "../uploads/club-media-storage.service";
import { CreateClubUseCase } from "./create-club.use-case";
import { DeactivateClubUseCase } from "./deactivate-club.use-case";
import { DiscoverClubsUseCase } from "./discover-clubs.use-case";
import { GetClubDetailUseCase } from "./get-club-detail.use-case";
import { UpdateClubUseCase } from "./update-club.use-case";

describe("Club use cases", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const applicationId = "880e8400-e29b-41d4-a716-446655440003";
  const clubId = "770e8400-e29b-41d4-a716-446655440002";
  const now = new Date("2026-12-30T10:00:00.000Z");

  const baseDetail = {
    id: clubId,
    name: "Malabar Strikers FC",
    description: "Grassroots club",
    logoUrl: "public/clubs/logos/new-logo.webp",
    coverImageUrl: null,
    location: "Calicut Beach",
    district: KeralaDistrict.Kozhikode,
    contactEmail: "club@example.com",
    contactPhone: "+919876543210",
    status: ClubStatus.ACTIVE,
    activeMemberCount: 1,
    manager: {
      userId,
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
      profileImageUrl: "public/users/u1/avatar.webp",
    },
    createdAt: now,
    updatedAt: now,
  };

  let repo: jest.Mocked<IClubRepository>;
  let clubMediaStorageService: jest.Mocked<
    Pick<
      ClubMediaStorageService,
      "promoteClubMedia" | "cleanupReplacedClubMedia"
    >
  >;
  let fileStorageService: jest.Mocked<
    Pick<IFileStorageService, "resolvePublicUrl">
  >;
  let logger: jest.Mocked<IAppLogger>;

  beforeEach(() => {
    repo = {
      assertCanCreateClub: jest.fn().mockResolvedValue(undefined),
      assertActiveManagerOfActiveClub: jest.fn().mockResolvedValue(undefined),
      createClubAtomic: jest.fn().mockResolvedValue({
        club: {
          id: clubId,
          name: "Malabar Strikers FC",
          description: "Grassroots club",
          logoUrl: "public/clubs/logos/new-logo.webp",
          coverImageUrl: null,
          location: "Calicut Beach",
          district: KeralaDistrict.Kozhikode,
          contactEmail: "club@example.com",
          contactPhone: "+919876543210",
          createdBy: userId,
          status: ClubStatus.ACTIVE,
          createdAt: now,
          updatedAt: now,
        },
        membership: {
          id: "mem-1",
          clubId,
          userId,
          role: ClubMembershipRole.MANAGER,
          status: ClubMembershipStatus.ACTIVE,
          joinedAt: now,
          leftAt: null,
          removedBy: null,
          removalReason: null,
          createdAt: now,
          updatedAt: now,
        },
      }),
      listActiveClubs: jest.fn().mockResolvedValue({
        items: [
          {
            id: clubId,
            name: "Malabar Strikers FC",
            description: "Grassroots club",
            logoUrl: "public/clubs/logos/new-logo.webp",
            coverImageUrl: null,
            location: "Calicut Beach",
            district: KeralaDistrict.Kozhikode,
            status: ClubStatus.ACTIVE,
            activeMemberCount: 1,
            createdAt: now,
          },
        ],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
      findClubDetailById: jest.fn().mockResolvedValue(baseDetail),
      updateClubOperationalFields: jest.fn().mockResolvedValue({
        detail: baseDetail,
        previousLogoUrl: "public/clubs/logos/old-logo.webp",
        previousCoverImageUrl: null,
      }),
      deactivateClubAtomic: jest.fn().mockResolvedValue({
        clubId,
        status: "INACTIVE",
        managerMembershipStatus: "LEFT",
        cancelledInvitationsCount: 1,
        cancelledJoinRequestsCount: 2,
        cancelledManagerTransfersCount: 0,
        nameDistrictReserved: true,
      }),
    };

    clubMediaStorageService = {
      promoteClubMedia: jest.fn().mockResolvedValue({
        objectKey: "public/clubs/logos/new-logo.webp",
        publicUrl: "https://cdn.trytrial.dev/public/clubs/logos/new-logo.webp",
        cleanupStaging: jest.fn().mockResolvedValue(undefined),
        rollbackPromotedObject: jest.fn().mockResolvedValue(undefined),
      }),
      cleanupReplacedClubMedia: jest.fn().mockResolvedValue(undefined),
    };

    fileStorageService = {
      resolvePublicUrl: jest
        .fn()
        .mockImplementation((key: string) => `https://cdn.trytrial.dev/${key}`),
    };

    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
  });

  it("creates club with promoted media, cleans staging on commit, and fails fast when not eligible", async () => {
    const useCase = new CreateClubUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    const created = await useCase.execute({
      userId,
      applicationId,
      name: "Malabar Strikers FC",
      location: "Calicut Beach",
      district: KeralaDistrict.Kozhikode,
      logoKey: `staging/users/${userId}/club-logos/s1.png`,
      logoUploadToken: "logo-token",
    });

    expect(created.club.logoUrl).toBe(
      "https://cdn.trytrial.dev/public/clubs/logos/new-logo.webp",
    );
    expect(created.membership.role).toBe(ClubMembershipRole.MANAGER);

    repo.assertCanCreateClub.mockRejectedValueOnce(
      new ManagerApprovalRequiredException(),
    );
    clubMediaStorageService.promoteClubMedia.mockClear();

    await expect(
      useCase.execute({
        userId,
        applicationId,
        name: "Malabar Strikers FC",
        location: "Calicut Beach",
        district: KeralaDistrict.Kozhikode,
        logoKey: `staging/users/${userId}/club-logos/s1.png`,
        logoUploadToken: "logo-token",
      }),
    ).rejects.toBeInstanceOf(ManagerApprovalRequiredException);
    expect(clubMediaStorageService.promoteClubMedia).not.toHaveBeenCalled();
  });

  it("rolls back promoted media if club creation transaction fails", async () => {
    const rollbackFn = jest.fn().mockResolvedValue(undefined);
    const cleanupFn = jest.fn().mockResolvedValue(undefined);
    clubMediaStorageService.promoteClubMedia.mockResolvedValueOnce({
      objectKey: "public/clubs/logos/new-logo.webp",
      publicUrl: "https://cdn.trytrial.dev/public/clubs/logos/new-logo.webp",
      cleanupStaging: cleanupFn,
      rollbackPromotedObject: rollbackFn,
    });
    repo.createClubAtomic.mockRejectedValueOnce(
      new ClubNameExistsInDistrictException(),
    );

    const useCase = new CreateClubUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    await expect(
      useCase.execute({
        userId,
        applicationId,
        name: "Malabar Strikers FC",
        location: "Calicut Beach",
        district: KeralaDistrict.Kozhikode,
        logoKey: `staging/users/${userId}/club-logos/s1.png`,
        logoUploadToken: "logo-token",
      }),
    ).rejects.toBeInstanceOf(ClubNameExistsInDistrictException);

    expect(rollbackFn).toHaveBeenCalledTimes(1);
    expect(cleanupFn).toHaveBeenCalledTimes(1);
  });

  it("lists active clubs and retrieves public club details without leaking private fields", async () => {
    const discoverUseCase = new DiscoverClubsUseCase(repo, fileStorageService);
    const page = await discoverUseCase.execute({
      page: 1,
      limit: 20,
      sortBy: "createdAt",
      sortOrder: "desc",
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.logoUrl).toBe(
      "https://cdn.trytrial.dev/public/clubs/logos/new-logo.webp",
    );

    const detailUseCase = new GetClubDetailUseCase(repo, fileStorageService);
    const detail = await detailUseCase.execute(clubId);
    expect(detail.manager?.profileImageUrl).toBe(
      "https://cdn.trytrial.dev/public/users/u1/avatar.webp",
    );

    repo.findClubDetailById.mockResolvedValueOnce(null);
    await expect(detailUseCase.execute(clubId)).rejects.toBeInstanceOf(
      ResourceNotFoundException,
    );
  });

  it("updates operational fields, cleans up old media after commit, and rolls back promoted media if update fails", async () => {
    const useCase = new UpdateClubUseCase(
      repo,
      clubMediaStorageService,
      fileStorageService,
      logger,
    );

    const updated = await useCase.execute({
      clubId,
      userId,
      location: "Marine Drive",
      logoKey: `staging/users/${userId}/club-logos/s2.png`,
      logoUploadToken: "logo-token-2",
    });
    expect(updated.id).toBe(clubId);
    expect(clubMediaStorageService.promoteClubMedia).toHaveBeenCalledWith({
      userId,
      purpose: "CLUB_LOGO",
      objectKey: `staging/users/${userId}/club-logos/s2.png`,
      uploadToken: "logo-token-2",
      clubId,
    });
    expect(
      clubMediaStorageService.cleanupReplacedClubMedia,
    ).toHaveBeenCalledWith(
      "CLUB_LOGO",
      "public/clubs/logos/old-logo.webp",
      userId,
      "public/clubs/logos/new-logo.webp",
    );

    const rollbackFn = jest.fn().mockResolvedValue(undefined);
    const cleanupFn = jest.fn().mockResolvedValue(undefined);
    clubMediaStorageService.cleanupReplacedClubMedia.mockClear();
    clubMediaStorageService.promoteClubMedia.mockResolvedValueOnce({
      objectKey: "public/clubs/logos/failed-logo.webp",
      publicUrl:
        "https://cdn.trytrial.dev/public/clubs/logos/failed-logo.webp",
      cleanupStaging: cleanupFn,
      rollbackPromotedObject: rollbackFn,
    });
    repo.updateClubOperationalFields.mockRejectedValueOnce(
      new UnauthorizedClubActionException(),
    );

    await expect(
      useCase.execute({
        clubId,
        userId,
        logoKey: `staging/users/${userId}/club-logos/s3.png`,
        logoUploadToken: "logo-token-3",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedClubActionException);

    expect(rollbackFn).toHaveBeenCalledTimes(1);
    expect(
      clubMediaStorageService.cleanupReplacedClubMedia,
    ).not.toHaveBeenCalled();

    clubMediaStorageService.promoteClubMedia.mockRejectedValueOnce(
      new UploadAuthorizationException("Wrong club token"),
    );
    await expect(
      useCase.execute({
        clubId,
        userId,
        logoKey: `staging/users/${userId}/club-logos/s4.png`,
        logoUploadToken: "wrong-club",
      }),
    ).rejects.toBeInstanceOf(UploadAuthorizationException);
  });

  it("deactivates club cleanly", async () => {
    const useCase = new DeactivateClubUseCase(repo, logger);
    const result = await useCase.execute({ clubId, userId });
    expect(result.status).toBe("INACTIVE");
    expect(result.nameDistrictReserved).toBe(true);
  });
});
