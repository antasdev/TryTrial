import { AccountStatus } from "../../domain/enums/account-status.enum";
import { UserRole } from "../../domain/enums/user-role.enum";
import type {
  IAdminSeedRepository,
} from "../../domain/repositories/admin-seed.repository.interface";
import { Argon2PasswordHasher } from "../../infrastructure/security/argon2-password-hasher";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import { SeedAdminUseCase } from "./seed-admin.use-case";

describe("SeedAdminUseCase", () => {
  const validEmail = "Admin.User@TryTrial.app";
  const normalizedEmail = "admin.user@trytrial.app";
  const validPassword = "AdminSeed!StrongPassword2026";
  const hashedPassword = "$argon2id$v=19$m=65536,t=3,p=4$salt$hash";

  let adminSeedRepository: jest.Mocked<IAdminSeedRepository>;
  let passwordHasher: jest.Mocked<IPasswordHasher>;
  let logger: jest.Mocked<IAppLogger>;
  let useCase: SeedAdminUseCase;

  beforeEach(() => {
    adminSeedRepository = {
      findForSeedByEmail: jest.fn().mockResolvedValue(null),
      createSeedAdmin: jest.fn().mockResolvedValue({
        outcome: "CREATED",
        userId: "admin-uuid-1",
        email: normalizedEmail,
        role: UserRole.ADMIN,
        status: AccountStatus.ACTIVE,
        userName: "admin_user",
      }),
    };
    passwordHasher = {
      hash: jest.fn().mockResolvedValue(hashedPassword),
      verify: jest.fn(),
    };
    logger = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    useCase = new SeedAdminUseCase(
      adminSeedRepository,
      passwordHasher,
      logger,
    );
  });

  it("validates missing email and password environment variables without leaking secrets", async () => {
    await expect(
      useCase.execute({ email: undefined, password: validPassword }),
    ).rejects.toThrow("SEED_ADMIN_EMAIL environment variable is required.");

    await expect(
      useCase.execute({ email: "   ", password: validPassword }),
    ).rejects.toThrow("SEED_ADMIN_EMAIL environment variable is required.");

    await expect(
      useCase.execute({ email: validEmail, password: undefined }),
    ).rejects.toThrow("SEED_ADMIN_PASSWORD environment variable is required.");

    await expect(
      useCase.execute({ email: validEmail, password: "" }),
    ).rejects.toThrow("SEED_ADMIN_PASSWORD environment variable is required.");

    expect(adminSeedRepository.findForSeedByEmail).not.toHaveBeenCalled();
    expect(passwordHasher.hash).not.toHaveBeenCalled();
  });

  it("rejects invalid email formats and weak passwords cleanly without logging or echoing password", async () => {
    await expect(
      useCase.execute({ email: "not-an-email", password: validPassword }),
    ).rejects.toThrow("SEED_ADMIN_EMAIL must be a valid email address");

    for (const weak of [
      "            ",
      "Short1!a",
      "alllowercase12!",
      "ALLUPPERCASE12!",
      "NoDigitsHere!abc",
      "NoSpecialChar123",
    ]) {
      let thrown: unknown;
      try {
        await useCase.execute({ email: validEmail, password: weak });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).message).not.toContain(weak);
    }

    expect(adminSeedRepository.createSeedAdmin).not.toHaveBeenCalled();
  });

  it("creates an ACTIVE verified ADMIN account using real Argon2id hashing and logs safely", async () => {
    const realHasher = new Argon2PasswordHasher();
    const realUseCase = new SeedAdminUseCase(
      adminSeedRepository,
      realHasher,
      logger,
    );

    const result = await realUseCase.execute({
      email: `  ${validEmail} `,
      password: validPassword,
    });

    expect(adminSeedRepository.findForSeedByEmail).toHaveBeenCalledWith(
      normalizedEmail,
    );
    expect(adminSeedRepository.createSeedAdmin).toHaveBeenCalledTimes(1);

    const createInput = adminSeedRepository.createSeedAdmin.mock.calls[0]?.[0];
    expect(createInput).toBeDefined();
    if (!createInput) {
      throw new Error("Expected createSeedAdmin to be called.");
    }
    expect(createInput.email).toBe(normalizedEmail);
    expect(createInput.passwordHash).toMatch(/^\$argon2id\$/);
    await expect(
      realHasher.verify(createInput.passwordHash, validPassword),
    ).resolves.toBe(true);
    expect(createInput.userNameCandidates[0]).toBe("admin_user");
    expect(createInput.emailVerifiedAt).toBeInstanceOf(Date);

    expect(result).toEqual({
      outcome: "CREATED",
      userId: "admin-uuid-1",
      email: normalizedEmail,
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      userName: "admin_user",
    });

    const allLogText =
      JSON.stringify(logger.info.mock.calls) +
      JSON.stringify(logger.warn.mock.calls) +
      JSON.stringify(logger.error.mock.calls);
    expect(allLogText).not.toContain(validPassword);
    expect(allLogText).not.toContain("$argon2id$");
  });

  it("is idempotent on repeated execution and does not overwrite an existing ADMIN password", async () => {
    adminSeedRepository.findForSeedByEmail.mockResolvedValue({
      userId: "existing-admin-1",
      email: normalizedEmail,
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      userName: "admin_user",
    });

    const first = await useCase.execute({
      email: validEmail,
      password: validPassword,
    });
    const second = await useCase.execute({
      email: validEmail,
      password: validPassword,
    });

    expect(first).toEqual({
      outcome: "ALREADY_EXISTS",
      userId: "existing-admin-1",
      email: normalizedEmail,
      role: UserRole.ADMIN,
      status: AccountStatus.ACTIVE,
      userName: "admin_user",
    });
    expect(second).toEqual(first);
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(adminSeedRepository.createSeedAdmin).not.toHaveBeenCalled();
  });

  it("fails safely without promoting or overwriting when email belongs to an existing USER account", async () => {
    adminSeedRepository.findForSeedByEmail.mockResolvedValueOnce({
      userId: "regular-user-1",
      email: normalizedEmail,
      role: UserRole.USER,
      status: AccountStatus.ACTIVE,
      userName: "player_one",
    });

    await expect(
      useCase.execute({ email: validEmail, password: validPassword }),
    ).rejects.toThrow("non-admin account");

    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(adminSeedRepository.createSeedAdmin).not.toHaveBeenCalled();
  });
});
