import { KeralaDistrict } from "../../domain/enums/kerala-district.enum";
import {
  AccessTokenUnauthorizedException,
  DuplicatePlayerPositionException,
  DuplicatePlayerSkillException,
  PlayerPositionNotFoundException,
  PlayerProfileAlreadyExistsException,
  PlayerProfileNotFoundException,
  PlayerProfileValidationException,
  PlayerSkillNotFoundException,
  PositionNotFoundException,
  SkillNotFoundException,
} from "../../domain/exceptions/domain.exception";
import type { IPlayerProfileRepository } from "../../domain/repositories/player-profile.repository.interface";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import { AddPlayerPositionUseCase } from "./add-player-position.use-case";
import { AddPlayerSkillUseCase } from "./add-player-skill.use-case";
import { CreatePlayerProfileUseCase } from "./create-player-profile.use-case";
import { GetOwnPlayerProfileUseCase } from "./get-own-player-profile.use-case";
import { ListPositionsUseCase } from "./list-positions.use-case";
import { ListSkillsUseCase } from "./list-skills.use-case";
import { RemovePlayerPositionUseCase } from "./remove-player-position.use-case";
import { RemovePlayerSkillUseCase } from "./remove-player-skill.use-case";
import { UpdateOwnPlayerProfileUseCase } from "./update-own-player-profile.use-case";
import { UpdatePlayerVisibilityUseCase } from "./update-player-visibility.use-case";

describe("PlayerProfile, Position, and Skill Use Cases", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const posId1 = "550e8400-e29b-41d4-a716-446655440011";
  const skillId1 = "550e8400-e29b-41d4-a716-446655440021";

  const sampleProfile = {
    id: "pp-1",
    userId,
    experienceYears: 4,
    district: KeralaDistrict.Ernakulam,
    isDiscoverable: true,
    positions: [
      { id: "ppos-1", positionId: posId1, name: "Midfielder", code: "CM", isPrimary: true },
    ],
    skills: [{ id: "pskill-1", skillId: skillId1, name: "Passing" }],
    createdAt: new Date("2026-12-29T10:00:00.000Z"),
    updatedAt: new Date("2026-12-29T10:00:00.000Z"),
  };

  let repo: jest.Mocked<IPlayerProfileRepository>;
  let logger: jest.Mocked<IAppLogger>;

  beforeEach(() => {
    repo = {
      createProfile: jest.fn().mockResolvedValue(sampleProfile),
      findOwnProfileByUserId: jest.fn().mockResolvedValue(sampleProfile),
      findPublicPlayerProfile: jest.fn().mockResolvedValue(null),
      discoverPlayers: jest
        .fn()
        .mockResolvedValue({ items: [], totalItems: 0 }),
      updateOwnProfileByUserId: jest.fn().mockResolvedValue(sampleProfile),
      updateVisibilityByUserId: jest
        .fn()
        .mockResolvedValue({ isDiscoverable: false }),
      listPositionsCatalog: jest
        .fn()
        .mockResolvedValue([{ id: posId1, name: "Midfielder", code: "CM" }]),
      addOwnPosition: jest.fn().mockResolvedValue(sampleProfile.positions),
      removeOwnPosition: jest.fn().mockResolvedValue([]),
      listSkillsCatalog: jest
        .fn()
        .mockResolvedValue([{ id: skillId1, name: "Passing" }]),
      addOwnSkill: jest.fn().mockResolvedValue(sampleProfile.skills),
      removeOwnSkill: jest.fn().mockResolvedValue([]),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
  });

  it("CreatePlayerProfileUseCase validates inputs, delegates, and handles duplicates", async () => {
    const useCase = new CreatePlayerProfileUseCase(repo, logger);
    await expect(useCase.execute({ userId })).resolves.toEqual(sampleProfile);
    expect(repo.createProfile).toHaveBeenCalledWith({
      userId,
      experienceYears: null,
      district: null,
      isDiscoverable: true,
      positions: [],
      skillIds: [],
    });

    await expect(
      useCase.execute({ userId, experienceYears: 2.5 }),
    ).rejects.toBeInstanceOf(PlayerProfileValidationException);

    repo.createProfile.mockRejectedValueOnce(
      new PlayerProfileAlreadyExistsException(),
    );
    await expect(useCase.execute({ userId })).rejects.toBeInstanceOf(
      PlayerProfileAlreadyExistsException,
    );
  });

  it("GetOwnPlayerProfileUseCase returns own profile or throws PlayerProfileNotFoundException", async () => {
    const useCase = new GetOwnPlayerProfileUseCase(repo, logger);
    await expect(useCase.execute({ userId })).resolves.toEqual(sampleProfile);

    repo.findOwnProfileByUserId.mockResolvedValueOnce(null);
    await expect(useCase.execute({ userId })).rejects.toBeInstanceOf(
      PlayerProfileNotFoundException,
    );
  });

  it("UpdateOwnPlayerProfileUseCase validates partial updates and throws when profile missing", async () => {
    const useCase = new UpdateOwnPlayerProfileUseCase(repo, logger);
    await expect(
      useCase.execute({ userId, district: KeralaDistrict.Kozhikode }),
    ).resolves.toEqual(sampleProfile);

    await expect(useCase.execute({ userId })).rejects.toBeInstanceOf(
      PlayerProfileValidationException,
    );
    await expect(
      useCase.execute({ userId, experienceYears: -2 }),
    ).rejects.toBeInstanceOf(PlayerProfileValidationException);

    repo.updateOwnProfileByUserId.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({ userId, experienceYears: 5 }),
    ).rejects.toBeInstanceOf(PlayerProfileNotFoundException);
  });

  it("UpdatePlayerVisibilityUseCase updates visibility or throws PlayerProfileNotFoundException", async () => {
    const useCase = new UpdatePlayerVisibilityUseCase(repo, logger);
    await expect(
      useCase.execute({ userId, isDiscoverable: false }),
    ).resolves.toEqual({ isDiscoverable: false });

    repo.updateVisibilityByUserId.mockResolvedValueOnce(null);
    await expect(
      useCase.execute({ userId, isDiscoverable: true }),
    ).rejects.toBeInstanceOf(PlayerProfileNotFoundException);
  });

  it("Position use cases cover catalog list, add, duplicate, missing position, and remove", async () => {
    const listUseCase = new ListPositionsUseCase(repo, logger);
    await expect(listUseCase.execute()).resolves.toEqual([
      { id: posId1, name: "Midfielder", code: "CM" },
    ]);

    const addUseCase = new AddPlayerPositionUseCase(repo, logger);
    await expect(
      addUseCase.execute({ userId, positionId: posId1, isPrimary: true }),
    ).resolves.toEqual(sampleProfile.positions);

    repo.addOwnPosition.mockRejectedValueOnce(new PositionNotFoundException());
    await expect(
      addUseCase.execute({ userId, positionId: posId1 }),
    ).rejects.toBeInstanceOf(PositionNotFoundException);

    repo.addOwnPosition.mockRejectedValueOnce(
      new DuplicatePlayerPositionException(),
    );
    await expect(
      addUseCase.execute({ userId, positionId: posId1 }),
    ).rejects.toBeInstanceOf(DuplicatePlayerPositionException);

    const removeUseCase = new RemovePlayerPositionUseCase(repo, logger);
    await expect(
      removeUseCase.execute({ userId, positionId: posId1 }),
    ).resolves.toEqual([]);

    repo.removeOwnPosition.mockRejectedValueOnce(
      new PlayerPositionNotFoundException(),
    );
    await expect(
      removeUseCase.execute({ userId, positionId: posId1 }),
    ).rejects.toBeInstanceOf(PlayerPositionNotFoundException);
  });

  it("Skill use cases cover catalog list, add, duplicate, missing skill, remove, and auth checks", async () => {
    const listUseCase = new ListSkillsUseCase(repo, logger);
    await expect(listUseCase.execute()).resolves.toEqual([
      { id: skillId1, name: "Passing" },
    ]);

    const addUseCase = new AddPlayerSkillUseCase(repo, logger);
    await expect(
      addUseCase.execute({ userId, skillId: skillId1 }),
    ).resolves.toEqual(sampleProfile.skills);

    await expect(
      addUseCase.execute({ userId: "", skillId: skillId1 }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);

    repo.addOwnSkill.mockRejectedValueOnce(new SkillNotFoundException());
    await expect(
      addUseCase.execute({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(SkillNotFoundException);

    repo.addOwnSkill.mockRejectedValueOnce(new DuplicatePlayerSkillException());
    await expect(
      addUseCase.execute({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(DuplicatePlayerSkillException);

    const removeUseCase = new RemovePlayerSkillUseCase(repo, logger);
    await expect(
      removeUseCase.execute({ userId, skillId: skillId1 }),
    ).resolves.toEqual([]);

    repo.removeOwnSkill.mockRejectedValueOnce(
      new PlayerSkillNotFoundException(),
    );
    await expect(
      removeUseCase.execute({ userId, skillId: skillId1 }),
    ).rejects.toBeInstanceOf(PlayerSkillNotFoundException);
  });
});
