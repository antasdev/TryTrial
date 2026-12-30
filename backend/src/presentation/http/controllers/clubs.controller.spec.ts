import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Test, TestingModule } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { CreateClubUseCase } from "../../../application/use-cases/create-club.use-case";
import { DeactivateClubUseCase } from "../../../application/use-cases/deactivate-club.use-case";
import { DiscoverClubsUseCase } from "../../../application/use-cases/discover-clubs.use-case";
import { GetClubDetailUseCase } from "../../../application/use-cases/get-club-detail.use-case";
import { UpdateClubUseCase } from "../../../application/use-cases/update-club.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { KeralaDistrict } from "../../../domain/enums/kerala-district.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import { AccessTokenUnauthorizedException } from "../../../domain/exceptions/domain.exception";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import { ClubsController } from "./clubs.controller";

describe("ClubsController", () => {
  const userId = "550e8400-e29b-41d4-a716-446655440000";
  const clubId = "770e8400-e29b-41d4-a716-446655440002";

  let controller: ClubsController;
  let createClubUseCase: jest.Mocked<Pick<CreateClubUseCase, "execute">>;
  let discoverClubsUseCase: jest.Mocked<Pick<DiscoverClubsUseCase, "execute">>;
  let getClubDetailUseCase: jest.Mocked<Pick<GetClubDetailUseCase, "execute">>;
  let updateClubUseCase: jest.Mocked<Pick<UpdateClubUseCase, "execute">>;
  let deactivateClubUseCase: jest.Mocked<
    Pick<DeactivateClubUseCase, "execute">
  >;

  beforeEach(async () => {
    createClubUseCase = {
      execute: jest.fn().mockResolvedValue({ club: { id: clubId } }),
    };
    discoverClubsUseCase = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        pagination: {
          page: 1,
          limit: 20,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    };
    getClubDetailUseCase = {
      execute: jest.fn().mockResolvedValue({ id: clubId }),
    };
    updateClubUseCase = {
      execute: jest.fn().mockResolvedValue({ id: clubId }),
    };
    deactivateClubUseCase = {
      execute: jest
        .fn()
        .mockResolvedValue({ clubId, status: "INACTIVE" }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [ClubsController],
      providers: [
        { provide: CreateClubUseCase, useValue: createClubUseCase },
        { provide: DiscoverClubsUseCase, useValue: discoverClubsUseCase },
        { provide: GetClubDetailUseCase, useValue: getClubDetailUseCase },
        { provide: UpdateClubUseCase, useValue: updateClubUseCase },
        { provide: DeactivateClubUseCase, useValue: deactivateClubUseCase },
      ],
    }).compile();

    controller = moduleRef.get(ClubsController);
  });

  it("protects club endpoints with JwtAuthGuard and ZodValidationPipe on POST", () => {
    const guards = Reflect.getMetadata(
      GUARDS_METADATA,
      ClubsController,
    ) as unknown[];
    const pipes = Reflect.getMetadata(
      PIPES_METADATA,
      ClubsController.prototype.createClub,
    ) as unknown[];

    expect(guards).toEqual([JwtAuthGuard]);
    expect(pipes).toEqual([ZodValidationPipe]);
  });

  it("delegates create, discover, detail, update, and deactivate calls cleanly", async () => {
    const req = {
      requestId: "req-club-1",
      user: {
        userId,
        email: "mgr@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    };

    await controller.createClub(
      {
        applicationId: "880e8400-e29b-41d4-a716-446655440003",
        name: "Malabar FC",
        location: "Calicut",
        district: KeralaDistrict.Kozhikode,
      },
      req,
    );
    expect(createClubUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ userId, name: "Malabar FC" }),
    );

    const listRes = await controller.discoverClubs(
      {
        page: 1,
        limit: 20,
        sortBy: "createdAt",
        sortOrder: "desc",
      },
      req,
    );
    expect(listRes.success).toBe(true);

    await controller.getClubDetail(clubId, req);
    expect(getClubDetailUseCase.execute).toHaveBeenCalledWith(clubId);

    await controller.updateClub(clubId, { location: "Marine Drive" }, req);
    expect(updateClubUseCase.execute).toHaveBeenCalledWith({
      clubId,
      userId,
      location: "Marine Drive",
    });

    await controller.deactivateClub(clubId, req);
    expect(deactivateClubUseCase.execute).toHaveBeenCalledWith({
      clubId,
      userId,
    });

    await expect(
      controller.getClubDetail(clubId, { requestId: "missing-user" }),
    ).rejects.toBeInstanceOf(AccessTokenUnauthorizedException);
  });
});
