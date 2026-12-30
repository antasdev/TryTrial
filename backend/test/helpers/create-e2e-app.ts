import type { INestApplication, Type } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, type TestingModule, type TestingModuleBuilder } from "@nestjs/testing";
import type { App } from "supertest/types";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";
import {
  AUTH_SESSION_STORE,
} from "../../src/application/interfaces/auth-session-store.interface";
import {
  EMAIL_SENDER,
} from "../../src/application/interfaces/email-sender.interface";
import {
  ERASURE_ACTION_TOKEN_STORE,
} from "../../src/application/interfaces/erasure-action-token-store.interface";
import {
  FILE_STORAGE_SERVICE,
} from "../../src/application/interfaces/file-storage-service.interface";
import {
  UPLOAD_TOKEN_STORE,
} from "../../src/application/interfaces/upload-token-store.interface";
import {
  PASSWORD_RESET_STORE,
} from "../../src/application/interfaces/password-reset-store.interface";
import {
  VERIFICATION_STORE,
} from "../../src/application/interfaces/verification-store.interface";
import { ACCOUNT_LIFECYCLE_REPOSITORY } from "../../src/domain/repositories/account-lifecycle.repository.interface";
import { ADMIN_USER_REPOSITORY } from "../../src/domain/repositories/admin-user.repository.interface";
import { CLUB_INVITATION_REPOSITORY } from "../../src/domain/repositories/club-invitation.repository.interface";
import { CLUB_JOIN_REQUEST_REPOSITORY } from "../../src/domain/repositories/club-join-request.repository.interface";
import { CLUB_MANAGER_TRANSFER_REPOSITORY } from "../../src/domain/repositories/club-manager-transfer.repository.interface";
import { CLUB_MEMBERSHIP_REPOSITORY } from "../../src/domain/repositories/club-membership.repository.interface";
import { CLUB_REPOSITORY } from "../../src/domain/repositories/club.repository.interface";
import { PLAYER_PROFILE_REPOSITORY } from "../../src/domain/repositories/player-profile.repository.interface";
import { MANAGER_APPLICATION_REPOSITORY } from "../../src/domain/repositories/manager-application.repository.interface";
import { UPLOAD_AUTHORIZATION_REPOSITORY } from "../../src/domain/repositories/upload-authorization.repository.interface";
import { USER_BLOCK_REPOSITORY } from "../../src/domain/repositories/user-block.repository.interface";
import { USER_REPOSITORY } from "../../src/domain/repositories/user.repository.interface";
import { FakeEmailSender } from "../fakes/fake-email.sender";
import { FakeFileStorageService } from "../fakes/fake-file-storage.service";
import { InMemoryAuthSessionStore } from "../fakes/in-memory-auth-session.store";
import {
  InMemoryClubInvitationRepository,
  InMemoryClubJoinRequestRepository,
  InMemoryClubLifecycleStore,
  InMemoryClubManagerTransferRepository,
  InMemoryClubMembershipRepository,
} from "../fakes/in-memory-club-lifecycle.repositories";
import { InMemoryClubRepository } from "../fakes/in-memory-club.repository";
import { InMemoryErasureActionTokenStore } from "../fakes/in-memory-erasure-action-token.store";
import { InMemoryManagerApplicationRepository } from "../fakes/in-memory-manager-application.repository";
import { InMemoryPasswordResetStore } from "../fakes/in-memory-password-reset.store";
import { InMemoryPlayerProfileRepository } from "../fakes/in-memory-player-profile.repository";
import { InMemoryUploadAuthorizationRepository } from "../fakes/in-memory-upload-authorization.repository";
import { InMemoryUploadTokenStore } from "../fakes/in-memory-upload-token.store";
import { InMemoryUserBlockRepository } from "../fakes/in-memory-user-block.repository";
import { InMemoryUserRepository } from "../fakes/in-memory-user.repository";
import { InMemoryVerificationStore } from "../fakes/in-memory-verification.store";

export const E2E_TRUSTED_ORIGIN = "http://localhost:5173";

export const E2E_TEST_CONFIG = {
  NODE_ENV: "test",
  FRONTEND_ORIGIN: E2E_TRUSTED_ORIGIN,
  OTP_HMAC_SECRET:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  JWT_ACCESS_SECRET: "e2e-test-access-secret-minimum-32-characters-long-1111",
  JWT_REFRESH_SECRET: "e2e-test-refresh-secret-minimum-32-characters-long-2222",
  JWT_ACCESS_EXPIRES_IN: "15m",
  JWT_REFRESH_EXPIRES_IN: "7d",
  PASSWORD_RESET_TTL_SECONDS: "900",
  STORAGE_REGION: "us-east-1",
  STORAGE_PUBLIC_BUCKET: "trytrial-test-public",
  STORAGE_PRIVATE_BUCKET: "trytrial-test-private",
  STORAGE_PUBLIC_BASE_URL:
    "https://trytrial-test-public.s3.us-east-1.amazonaws.com",
  UPLOAD_TOKEN_SECRET:
    "e2e-test-upload-token-secret-min-32-characters-long-3333",
} as const;

export interface CreateE2eAppOptions {
  configOverrides?: Record<string, string | undefined>;
  extraControllers?: Type<unknown>[];
  userRepository?: InMemoryUserRepository;
  userBlockRepository?: InMemoryUserBlockRepository;
  playerProfileRepository?: InMemoryPlayerProfileRepository;
  verificationStore?: InMemoryVerificationStore;
  authSessionStore?: InMemoryAuthSessionStore;
  passwordResetStore?: InMemoryPasswordResetStore;
  emailSender?: FakeEmailSender;
  fileStorageService?: FakeFileStorageService;
  uploadTokenStore?: InMemoryUploadTokenStore;
  uploadAuthorizationRepository?: InMemoryUploadAuthorizationRepository;
  managerApplicationRepository?: InMemoryManagerApplicationRepository;
  clubRepository?: InMemoryClubRepository;
  clubLifecycleStore?: InMemoryClubLifecycleStore;
  erasureActionTokenStore?: InMemoryErasureActionTokenStore;
  configureBuilder?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

export interface E2eAppContext {
  app: INestApplication<App>;
  moduleFixture: TestingModule;
  userRepository: InMemoryUserRepository;
  userBlockRepository: InMemoryUserBlockRepository;
  playerProfileRepository: InMemoryPlayerProfileRepository;
  verificationStore: InMemoryVerificationStore;
  authSessionStore: InMemoryAuthSessionStore;
  passwordResetStore: InMemoryPasswordResetStore;
  emailSender: FakeEmailSender;
  fileStorageService: FakeFileStorageService;
  uploadTokenStore: InMemoryUploadTokenStore;
  uploadAuthorizationRepository: InMemoryUploadAuthorizationRepository;
  managerApplicationRepository: InMemoryManagerApplicationRepository;
  clubRepository: InMemoryClubRepository;
  clubLifecycleStore: InMemoryClubLifecycleStore;
  clubInvitationRepository: InMemoryClubInvitationRepository;
  clubJoinRequestRepository: InMemoryClubJoinRequestRepository;
  clubMembershipRepository: InMemoryClubMembershipRepository;
  clubManagerTransferRepository: InMemoryClubManagerTransferRepository;
  erasureActionTokenStore: InMemoryErasureActionTokenStore;
  configValues: Record<string, string | undefined>;
}

export async function createE2eApp(
  options: CreateE2eAppOptions = {},
): Promise<E2eAppContext> {
  const userRepository = options.userRepository ?? new InMemoryUserRepository();
  const userBlockRepository =
    options.userBlockRepository ??
    new InMemoryUserBlockRepository(userRepository);
  const playerProfileRepository =
    options.playerProfileRepository ??
    new InMemoryPlayerProfileRepository(userRepository, userBlockRepository);
  const verificationStore =
    options.verificationStore ?? new InMemoryVerificationStore();
  const authSessionStore =
    options.authSessionStore ?? new InMemoryAuthSessionStore();
  const passwordResetStore =
    options.passwordResetStore ?? new InMemoryPasswordResetStore();
  const emailSender = options.emailSender ?? new FakeEmailSender();
  const fileStorageService =
    options.fileStorageService ?? new FakeFileStorageService();
  const uploadTokenStore =
    options.uploadTokenStore ?? new InMemoryUploadTokenStore();
  const uploadAuthorizationRepository =
    options.uploadAuthorizationRepository ??
    new InMemoryUploadAuthorizationRepository(userRepository);
  const managerApplicationRepository =
    options.managerApplicationRepository ??
    new InMemoryManagerApplicationRepository(
      userRepository,
      uploadAuthorizationRepository,
    );
  const clubRepository =
    options.clubRepository ??
    new InMemoryClubRepository(
      userRepository,
      managerApplicationRepository,
      uploadAuthorizationRepository,
    );
  userRepository.attachIntegrationRepos(
    playerProfileRepository,
    clubRepository,
  );
  playerProfileRepository.setClubRepository(clubRepository);
  const clubLifecycleStore =
    options.clubLifecycleStore ??
    new InMemoryClubLifecycleStore(
      clubRepository,
      userBlockRepository,
      playerProfileRepository,
    );
  const clubInvitationRepository = new InMemoryClubInvitationRepository(
    clubLifecycleStore,
  );
  const clubJoinRequestRepository = new InMemoryClubJoinRequestRepository(
    clubLifecycleStore,
  );
  const clubMembershipRepository = new InMemoryClubMembershipRepository(
    clubLifecycleStore,
  );
  const clubManagerTransferRepository =
    new InMemoryClubManagerTransferRepository(clubLifecycleStore);
  const erasureActionTokenStore =
    options.erasureActionTokenStore ?? new InMemoryErasureActionTokenStore();

  const configValues: Record<string, string | undefined> = {
    ...E2E_TEST_CONFIG,
    ...options.configOverrides,
  };

  let builder = Test.createTestingModule({
    imports: [AppModule],
    ...(options.extraControllers
      ? { controllers: options.extraControllers }
      : {}),
  })
    .overrideProvider(ConfigService)
    .useValue({
      get: (key: string) => configValues[key],
    })
    .overrideProvider(USER_REPOSITORY)
    .useValue(userRepository)
    .overrideProvider(ACCOUNT_LIFECYCLE_REPOSITORY)
    .useValue(userRepository)
    .overrideProvider(ADMIN_USER_REPOSITORY)
    .useValue(userRepository)
    .overrideProvider(USER_BLOCK_REPOSITORY)
    .useValue(userBlockRepository)
    .overrideProvider(PLAYER_PROFILE_REPOSITORY)
    .useValue(playerProfileRepository)
    .overrideProvider(VERIFICATION_STORE)
    .useValue(verificationStore)
    .overrideProvider(AUTH_SESSION_STORE)
    .useValue(authSessionStore)
    .overrideProvider(PASSWORD_RESET_STORE)
    .useValue(passwordResetStore)
    .overrideProvider(EMAIL_SENDER)
    .useValue(emailSender)
    .overrideProvider(FILE_STORAGE_SERVICE)
    .useValue(fileStorageService)
    .overrideProvider(UPLOAD_TOKEN_STORE)
    .useValue(uploadTokenStore)
    .overrideProvider(UPLOAD_AUTHORIZATION_REPOSITORY)
    .useValue(uploadAuthorizationRepository)
    .overrideProvider(MANAGER_APPLICATION_REPOSITORY)
    .useValue(managerApplicationRepository)
    .overrideProvider(CLUB_REPOSITORY)
    .useValue(clubRepository)
    .overrideProvider(CLUB_INVITATION_REPOSITORY)
    .useValue(clubInvitationRepository)
    .overrideProvider(CLUB_JOIN_REQUEST_REPOSITORY)
    .useValue(clubJoinRequestRepository)
    .overrideProvider(CLUB_MEMBERSHIP_REPOSITORY)
    .useValue(clubMembershipRepository)
    .overrideProvider(CLUB_MANAGER_TRANSFER_REPOSITORY)
    .useValue(clubManagerTransferRepository)
    .overrideProvider(ERASURE_ACTION_TOKEN_STORE)
    .useValue(erasureActionTokenStore);

  if (options.configureBuilder) {
    builder = options.configureBuilder(builder);
  }

  const moduleFixture = await builder.compile();
  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  return {
    app,
    moduleFixture,
    userRepository,
    userBlockRepository,
    playerProfileRepository,
    verificationStore,
    authSessionStore,
    passwordResetStore,
    emailSender,
    fileStorageService,
    uploadTokenStore,
    uploadAuthorizationRepository,
    managerApplicationRepository,
    clubRepository,
    clubLifecycleStore,
    clubInvitationRepository,
    clubJoinRequestRepository,
    clubMembershipRepository,
    clubManagerTransferRepository,
    erasureActionTokenStore,
    configValues,
  };
}
