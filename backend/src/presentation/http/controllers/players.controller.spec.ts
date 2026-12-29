import { ConfigService } from "@nestjs/config";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { AddPlayerPositionUseCase } from "../../../application/use-cases/add-player-position.use-case";
import { AddPlayerSkillUseCase } from "../../../application/use-cases/add-player-skill.use-case";
import { CreatePlayerProfileUseCase } from "../../../application/use-cases/create-player-profile.use-case";
import { DiscoverPlayersUseCase } from "../../../application/use-cases/discover-players.use-case";
import { GetOwnPlayerProfileUseCase } from "../../../application/use-cases/get-own-player-profile.use-case";
import { GetPublicPlayerProfileUseCase } from "../../../application/use-cases/get-public-player-profile.use-case";
import { ListPositionsUseCase } from "../../../application/use-cases/list-positions.use-case";
import { ListSkillsUseCase } from "../../../application/use-cases/list-skills.use-case";
import { RemovePlayerPositionUseCase } from "../../../application/use-cases/remove-player-position.use-case";
import { RemovePlayerSkillUseCase } from "../../../application/use-cases/remove-player-skill.use-case";
import { UpdateOwnPlayerProfileUseCase } from "../../../application/use-cases/update-own-player-profile.use-case";
import { UpdatePlayerVisibilityUseCase } from "../../../application/use-cases/update-player-visibility.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { PlayersController } from "./players.controller";

describe("PlayersController", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const createdAt = new Date("2026-12-29T10:00:00.000Z");
  const updatedAt = new Date("2026-12-29T10:05:00.000Z");

  const sampleProfile = {
    id: "pp-uuid-1",
    userId,
    experienceYears: 4,
    district: KeralaDistrict.Ernakulam,
    isDiscoverable: true,
    positions: [
      {
        id: "ppos-1",
        positionId: "pos-1",
        name: "Midfielder",
        code: "CM",
        isPrimary: true,
      },
    ],
    skills: [{ id: "pskill-1", skillId: "skill-1", name: "Passing" }],
    createdAt,
    updatedAt,
  };

  let controller: PlayersController;
  let createPlayerProfileUseCase: { execute: jest.Mock };
  let getOwnPlayerProfileUseCase: { execute: jest.Mock };
  let updateOwnPlayerProfileUseCase: { execute: jest.Mock };
  let updatePlayerVisibilityUseCase: { execute: jest.Mock };
  let listPositionsUseCase: { execute: jest.Mock };
  let addPlayerPositionUseCase: { execute: jest.Mock };
  let removePlayerPositionUseCase: { execute: jest.Mock };
  let listSkillsUseCase: { execute: jest.Mock };
  let addPlayerSkillUseCase: { execute: jest.Mock };
  let removePlayerSkillUseCase: { execute: jest.Mock };
  let getPublicPlayerProfileUseCase: { execute: jest.Mock };
  let discoverPlayersUseCase: { execute: jest.Mock };

  beforeEach(async () => {
    createPlayerProfileUseCase = {
      execute: jest.fn().mockResolvedValue(sampleProfile),
    };
    getOwnPlayerProfileUseCase = {
      execute: jest.fn().mockResolvedValue(sampleProfile),
    };
    updateOwnPlayerProfileUseCase = {
      execute: jest.fn().mockResolvedValue(sampleProfile),
    };
    updatePlayerVisibilityUseCase = {
      execute: jest.fn().mockResolvedValue({ isDiscoverable: false }),
    };
    listPositionsUseCase = {
      execute: jest
        .fn()
        .mockResolvedValue([{ id: "pos-1", name: "Midfielder", code: "CM" }]),
    };
    addPlayerPositionUseCase = {
      execute: jest.fn().mockResolvedValue(sampleProfile.positions),
    };
    removePlayerPositionUseCase = {
      execute: jest.fn().mockResolvedValue([]),
    };
    listSkillsUseCase = {
      execute: jest
        .fn()
        .mockResolvedValue([{ id: "skill-1", name: "Passing" }]),
    };
    addPlayerSkillUseCase = {
      execute: jest.fn().mockResolvedValue(sampleProfile.skills),
    };
    removePlayerSkillUseCase = {
      execute: jest.fn().mockResolvedValue([]),
    };
    getPublicPlayerProfileUseCase = {
      execute: jest.fn().mockResolvedValue({
        userId: "550e8400-e29b-41d4-a716-446655440001",
        userName: "arjun_cm",
        displayName: "Arjun CM",
        profileImage: "public/users/target/avatar.webp",
        bio: "Playmaker",
        location: "Kochi",
        experienceYears: 4,
        district: KeralaDistrict.Ernakulam,
        positions: sampleProfile.positions,
        skills: sampleProfile.skills,
        isDiscoverable: true,
        createdAt,
        updatedAt,
      }),
    };
    discoverPlayersUseCase = {
      execute: jest.fn().mockResolvedValue({
        items: [
          {
            userId: "550e8400-e29b-41d4-a716-446655440001",
            userName: "arjun_cm",
            displayName: "Arjun CM",
            profileImage: "public/users/target/avatar.webp",
            location: "Kochi",
            experienceYears: 4,
            district: KeralaDistrict.Ernakulam,
            positions: sampleProfile.positions,
            skills: sampleProfile.skills,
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
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [PlayersController],
      providers: [
        {
          provide: CreatePlayerProfileUseCase,
          useValue: createPlayerProfileUseCase,
        },
        {
          provide: GetOwnPlayerProfileUseCase,
          useValue: getOwnPlayerProfileUseCase,
        },
        {
          provide: UpdateOwnPlayerProfileUseCase,
          useValue: updateOwnPlayerProfileUseCase,
        },
        {
          provide: UpdatePlayerVisibilityUseCase,
          useValue: updatePlayerVisibilityUseCase,
        },
        { provide: ListPositionsUseCase, useValue: listPositionsUseCase },
        {
          provide: AddPlayerPositionUseCase,
          useValue: addPlayerPositionUseCase,
        },
        {
          provide: RemovePlayerPositionUseCase,
          useValue: removePlayerPositionUseCase,
        },
        { provide: ListSkillsUseCase, useValue: listSkillsUseCase },
        { provide: AddPlayerSkillUseCase, useValue: addPlayerSkillUseCase },
        {
          provide: RemovePlayerSkillUseCase,
          useValue: removePlayerSkillUseCase,
        },
        {
          provide: GetPublicPlayerProfileUseCase,
          useValue: getPublicPlayerProfileUseCase,
        },
        {
          provide: DiscoverPlayersUseCase,
          useValue: discoverPlayersUseCase,
        },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === "STORAGE_PUBLIC_BASE_URL"
                ? "https://cdn.trytrial.dev"
                : undefined,
          },
        },
      ],
    }).compile();

    controller = moduleRef.get<PlayersController>(PlayersController);
  });

  const authReq = (requestId = "req-player-1") => ({
    requestId,
    user: {
      userId,
      email: "player@example.com",
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
    },
  });

  it("protects PlayersController with JwtAuthGuard at controller level", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      PlayersController,
    ) as unknown[];
    expect(guards).toEqual([JwtAuthGuard]);
  });

  it("delegates create, get own, update, and visibility endpoints and maps sanitized DTO", async () => {
    const created = await controller.createProfile(
      { experienceYears: 4, district: KeralaDistrict.Ernakulam },
      authReq("req-create"),
    );
    expect(created.data).toEqual({
      id: "pp-uuid-1",
      experienceYears: 4,
      district: KeralaDistrict.Ernakulam,
      isDiscoverable: true,
      positions: sampleProfile.positions,
      skills: sampleProfile.skills,
      currentClub: null,
      createdAt: "2026-12-29T10:00:00.000Z",
      updatedAt: "2026-12-29T10:05:00.000Z",
    });
    expect("userId" in created.data).toBe(false);

    await controller.getOwnProfile(authReq("req-get"));
    expect(getOwnPlayerProfileUseCase.execute).toHaveBeenCalledWith({ userId });

    await controller.updateOwnProfile(
      { district: KeralaDistrict.Kozhikode },
      authReq("req-patch"),
    );
    expect(updateOwnPlayerProfileUseCase.execute).toHaveBeenCalledWith({
      userId,
      experienceYears: undefined,
      district: KeralaDistrict.Kozhikode,
      isDiscoverable: undefined,
    });

    const vis = await controller.updateVisibility(
      { isDiscoverable: false },
      authReq("req-vis"),
    );
    expect(vis.data).toEqual({ isDiscoverable: false });
  });

  it("delegates positions and skills catalog/add/remove endpoints and fails closed without user", async () => {
    const posCat = await controller.listPositions(authReq());
    expect(posCat.data).toEqual([
      { id: "pos-1", name: "Midfielder", code: "CM" },
    ]);

    await controller.addOwnPosition(
      { positionId: "pos-1", isPrimary: true },
      authReq(),
    );
    expect(addPlayerPositionUseCase.execute).toHaveBeenCalledWith({
      userId,
      positionId: "pos-1",
      isPrimary: true,
    });

    await controller.removeOwnPosition({ positionId: "pos-1" }, authReq());
    expect(removePlayerPositionUseCase.execute).toHaveBeenCalledWith({
      userId,
      positionId: "pos-1",
    });

    const skillCat = await controller.listSkills(authReq());
    expect(skillCat.data).toEqual([{ id: "skill-1", name: "Passing" }]);

    await controller.addOwnSkill({ skillId: "skill-1" }, authReq());
    expect(addPlayerSkillUseCase.execute).toHaveBeenCalledWith({
      userId,
      skillId: "skill-1",
    });

    await controller.removeOwnSkill({ skillId: "skill-1" }, authReq());
    expect(removePlayerSkillUseCase.execute).toHaveBeenCalledWith({
      userId,
      skillId: "skill-1",
    });

    await expect(controller.getOwnProfile({})).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
  });

  it("delegates public player profile and player discovery endpoints and resolves profileImage URLs", async () => {
    const publicRes = await controller.getPublicProfile(
      { userId: "550e8400-e29b-41d4-a716-446655440001" },
      authReq("req-pub-player"),
    );
    expect(getPublicPlayerProfileUseCase.execute).toHaveBeenCalledWith({
      requesterUserId: userId,
      targetUserId: "550e8400-e29b-41d4-a716-446655440001",
    });
    expect(publicRes.data.profileImage).toBe(
      "https://cdn.trytrial.dev/public/users/target/avatar.webp",
    );

    const discoverRes = await controller.discoverPlayers(
      {
        q: "arjun",
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 20,
      },
      authReq("req-discover"),
    );
    expect(discoverPlayersUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        requesterUserId: userId,
        q: "arjun",
        district: KeralaDistrict.Ernakulam,
        page: 1,
        limit: 20,
      }),
    );
    expect(discoverRes.data[0]?.profileImage).toBe(
      "https://cdn.trytrial.dev/public/users/target/avatar.webp",
    );
    expect(discoverRes.pagination.totalItems).toBe(1);
  });
});
