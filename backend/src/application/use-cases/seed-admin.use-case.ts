import { UserRole } from "../../domain/enums/user-role.enum";
import type { IAdminSeedRepository } from "../../domain/repositories/admin-seed.repository.interface";
import type { SeedAdminCommand, SeedAdminResult } from "../dto/seed-admin.dto";
import type { IAppLogger } from "../interfaces/app-logger.interface";
import type { IPasswordHasher } from "../interfaces/password-hasher.interface";
import { buildUsernameCandidates } from "../services/username-generator";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 255;
const MIN_ADMIN_PASSWORD_LENGTH = 12;
const MAX_ADMIN_PASSWORD_LENGTH = 128;
const DEFAULT_ADMIN_DISPLAY_NAME = "Platform Administrator";
const MAX_DISPLAY_NAME_LENGTH = 100;

/**
 * Validates environment-configured administrator seed inputs and provisions an
 * initial verified ADMIN account idempotently without modifying existing accounts.
 */
export class SeedAdminUseCase {
  constructor(
    private readonly adminSeedRepository: IAdminSeedRepository,
    private readonly passwordHasher: IPasswordHasher,
    private readonly logger: IAppLogger,
  ) {}

  async execute(command: SeedAdminCommand): Promise<SeedAdminResult> {
    const email = this.validateEmail(command.email);
    const password = this.validatePassword(command.password);
    const displayName = this.resolveDisplayName(command.displayName);

    const existing = await this.adminSeedRepository.findForSeedByEmail(email);
    if (existing) {
      if (existing.role !== UserRole.ADMIN) {
        throw new Error(
          "Cannot seed initial admin: SEED_ADMIN_EMAIL already belongs to a non-admin account.",
        );
      }

      this.logger.info("Initial admin account already exists; skipping seed", {
        userId: existing.userId,
        email: existing.email,
        outcome: "ALREADY_EXISTS",
      });

      return {
        outcome: "ALREADY_EXISTS",
        userId: existing.userId,
        email: existing.email,
        role: UserRole.ADMIN,
        status: existing.status,
        userName: existing.userName,
      };
    }

    const passwordHash = await this.passwordHasher.hash(password);
    const userNameCandidates = buildUsernameCandidates(email, "admin");

    const created = await this.adminSeedRepository.createSeedAdmin({
      email,
      passwordHash,
      userNameCandidates,
      displayName,
      emailVerifiedAt: new Date(),
    });

    if (created.role !== UserRole.ADMIN) {
      throw new Error(
        "Cannot seed initial admin: SEED_ADMIN_EMAIL already belongs to a non-admin account.",
      );
    }

    this.logger.info("Initial admin seed completed", {
      userId: created.userId,
      email: created.email,
      outcome: created.outcome,
    });

    return {
      outcome: created.outcome,
      userId: created.userId,
      email: created.email,
      role: UserRole.ADMIN,
      status: created.status,
      userName: created.userName,
    };
  }

  private validateEmail(rawEmail: string | undefined): string {
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    if (!email) {
      throw new Error("SEED_ADMIN_EMAIL environment variable is required.");
    }
    if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
      throw new Error(
        "SEED_ADMIN_EMAIL must be a valid email address (max 255 characters).",
      );
    }
    return email;
  }

  private validatePassword(rawPassword: string | undefined): string {
    if (typeof rawPassword !== "string" || rawPassword.length === 0) {
      throw new Error("SEED_ADMIN_PASSWORD environment variable is required.");
    }
    if (rawPassword.trim().length === 0) {
      throw new Error(
        "SEED_ADMIN_PASSWORD must not consist solely of whitespace.",
      );
    }
    if (rawPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
      throw new Error(
        `SEED_ADMIN_PASSWORD must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters long.`,
      );
    }
    if (rawPassword.length > MAX_ADMIN_PASSWORD_LENGTH) {
      throw new Error(
        `SEED_ADMIN_PASSWORD must not exceed ${MAX_ADMIN_PASSWORD_LENGTH} characters.`,
      );
    }
    if (
      !/[A-Z]/.test(rawPassword) ||
      !/[a-z]/.test(rawPassword) ||
      !/[0-9]/.test(rawPassword) ||
      !/[^A-Za-z0-9]/.test(rawPassword)
    ) {
      throw new Error(
        "SEED_ADMIN_PASSWORD must contain at least one uppercase letter, lowercase letter, number, and special character.",
      );
    }
    return rawPassword;
  }

  private resolveDisplayName(rawDisplayName: string | undefined): string {
    const trimmed =
      typeof rawDisplayName === "string"
        ? rawDisplayName.trim().replace(/\s+/g, " ")
        : "";
    if (trimmed.length >= 2) {
      return trimmed.slice(0, MAX_DISPLAY_NAME_LENGTH);
    }
    return DEFAULT_ADMIN_DISPLAY_NAME;
  }
}
