import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import {
  AccessTokenUnauthorizedException,
  PlayerProfileNotFoundException,
  PlayerProfileValidationException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { DiscoverPlayersUseCase } from "./discover-players.use-case";
import { GetPublicPlayerProfileUseCase } from "./get-public-player-profile.use-case";

describe("Phase 2E Player Discovery & Public Profile Use Cases", () => {
  const requesterUserId = "550e8400-e29b-41d4-a716-446655440000";
  const targetUserId = "550e8400-e29b-41d4-a716-446655440001";
  const pos1 = "550e8400-e29b-41d4-a716-446655440101";
  const pos2 = "550e8400-e29b-41d4-a716-446655440102";
  const skill1 = "550e8400-e29b-41d4-a716-446655440201";

  let repo: jest.Mocked<
    Pick<
      IPlayerProfileRepository,
      "findPublicPlayerProfile" | "discoverPlayers"
    >
  >;
  let logger: jest.Mocked<IAppLogger>;

  beforeEach(() => {
    repo = {
      findPublicPlayerProfile: jest.fn(),
      discoverPlayers: jest
        .fn()
        .mockResolvedValue({ items: [], totalItems: 0 }),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
  });

  describe("GetPublicPlayerProfileUseCase", () => {
    it("returns public player profile when repository finds an eligible discoverable profile", async () => {
      const publicProfile = {
        userId: targetUserId,
        userName: "arjun_cm",
        displayName: "Arjun CM",
        profileImage: "public/users/target/avatar.webp",
        bio: "Playmaker",
        location: "Kochi",
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        positions: [
          {
            id: "pp-1",
            positionId: pos1,
            name: "Central Midfielder",
            code: "CM",
            isPrimary: true,
          },
        ],
        skills: [{ id: "ps-1", skillId: skill1, name: "Dribbling" }],
        isDiscoverable: true,
        createdAt: new Date("2026-12-20T00:00:00.000Z"),
        updatedAt: new Date("2026-12-29T00:00:00.000Z"),
      };
      repo.findPublicPlayerProfile.mockResolvedValueOnce(publicProfile);

      const useCase = new GetPublicPlayerProfileUseCase(
        repo as unknown as IPlayerProfileRepository,
        logger,
      );
      const result = await useCase.execute({ requesterUserId, targetUserId });

      expect(repo.findPublicPlayerProfile).toHaveBeenCalledWith({
        requesterUserId,
        targetUserId,
      });
      expect(result).toEqual(publicProfile);
    });

    it("throws PlayerProfileNotFoundException when missing, non-discoverable, ineligible, or blocked", async () => {
      repo.findPublicPlayerProfile.mockResolvedValueOnce(null);

      const useCase = new GetPublicPlayerProfileUseCase(
        repo as unknown as IPlayerProfileRepository,
        logger,
      );
      await expect(
        useCase.execute({ requesterUserId, targetUserId }),
      ).rejects.toBeInstanceOf(PlayerProfileNotFoundException);
    });

    it("rejects empty requesterUserId", async () => {
      const useCase = new GetPublicPlayerProfileUseCase(
        repo as unknown as IPlayerProfileRepository,
        logger,
      );
      await expect(
        useCase.execute({ requesterUserId: " ", targetUserId }),
      ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
    });
  });

  describe("DiscoverPlayersUseCase", () => {
    it("applies default page=1 limit=20, clamps limit to 50, deduplicates IDs, and computes pagination", async () => {
      repo.discoverPlayers.mockResolvedValueOnce({
        items: [
          {
            userId: targetUserId,
            userName: "arjun_cm",
            displayName: "Arjun CM",
            profileImage: null,
            location: "Kochi",
            experienceYears: 4,
            district: KeralaDistrict.Ernakulam,
            positions: [],
            skills: [],
          },
        ],
        totalItems: 55,
      });

      const useCase = new DiscoverPlayersUseCase(
        repo as unknown as IPlayerProfileRepository,
        logger,
      );
      const result = await useCase.execute({
        requesterUserId,
        q: "  arjun ",
        positions: [pos1, pos2, pos1],
        skills: [skill1, skill1],
        minExperience: 2,
        maxExperience: 6,
        district: KeralaDistrict.Ernakulam,
        page: 2,
        limit: 99,
      });

      expect(repo.discoverPlayers).toHaveBeenCalledWith({
        requesterUserId,
        q: "arjun",
        positionIds: [pos1, pos2],
        skillIds: [skill1],
        minExperience: 2,
        maxExperience: 6,
        district: KeralaDistrict.Ernakulam,
        page: 2,
        limit: 50,
      });
      expect(result.pagination).toEqual({
        page: 2,
        limit: 50,
        totalItems: 55,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      });
    });

    it("rejects empty search query, invalid experience range, fractional experience, and invalid district", async () => {
      const useCase = new DiscoverPlayersUseCase(
        repo as unknown as IPlayerProfileRepository,
        logger,
      );

      for (const badCommand of [
        { requesterUserId, q: "   " },
        { requesterUserId, minExperience: 5, maxExperience: 3 },
        { requesterUserId, minExperience: 1.5 },
        { requesterUserId, maxExperience: -1 },
        {
          requesterUserId,
          district: "Mumbai" as unknown as KeralaDistrict,
        },
      ]) {
        await expect(useCase.execute(badCommand)).rejects.toBeInstanceOf(
          PlayerProfileValidationException,
        );
      }

      expect(repo.discoverPlayers).not.toHaveBeenCalled();
    });
  });
});
