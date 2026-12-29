import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { PassportModule } from "@nestjs/passport";
import {
  APP_LOGGER,
  type IAppLogger,
} from "../../application/interfaces/app-logger.interface";
import { AUTHENTICATE_ACCESS_TOKEN_USE_CASE } from "../../application/interfaces/authenticate-access-token-use-case.interface";
import {
  AUTH_SESSION_STORE,
  type IAuthSessionStore,
} from "../../application/interfaces/auth-session-store.interface";
import {
  CRYPTO_SERVICE,
  type ICryptoService,
} from "../../application/interfaces/crypto-service.interface";
import {
  ERASURE_ACTION_TOKEN_STORE,
  type IErasureActionTokenStore,
} from "../../application/interfaces/erasure-action-token-store.interface";
import {
  EMAIL_SENDER,
  type IEmailSender,
} from "../../application/interfaces/email-sender.interface";
import {
  GOOGLE_OAUTH_CLIENT,
  type IGoogleOAuthClient,
} from "../../application/interfaces/google-oauth-client.interface";
import {
  OAUTH_STATE_STORE,
  type IOAuthStateStore,
} from "../../application/interfaces/oauth-state-store.interface";
import {
  OTP_SERVICE,
  type IOtpService,
} from "../../application/interfaces/otp-service.interface";
import {
  PASSWORD_HASHER,
  type IPasswordHasher,
} from "../../application/interfaces/password-hasher.interface";
import {
  PASSWORD_RESET_STORE,
  type IPasswordResetStore,
} from "../../application/interfaces/password-reset-store.interface";
import {
  TOKEN_SERVICE,
  type ITokenService,
} from "../../application/interfaces/token-service.interface";
import {
  VERIFICATION_STORE,
  type IVerificationStore,
} from "../../application/interfaces/verification-store.interface";
import { AuthenticateAccessTokenUseCase } from "../../application/use-cases/authenticate-access-token.use-case";
import { ForgotPasswordUseCase } from "../../application/use-cases/forgot-password.use-case";
import { GetCurrentUserUseCase } from "../../application/use-cases/get-current-user.use-case";
import { HandleGoogleCallbackUseCase } from "../../application/use-cases/handle-google-callback.use-case";
import { InitiateGoogleAuthUseCase } from "../../application/use-cases/initiate-google-auth.use-case";
import { LoginUseCase } from "../../application/use-cases/login.use-case";
import { LogoutUseCase } from "../../application/use-cases/logout.use-case";
import { RefreshTokenUseCase } from "../../application/use-cases/refresh-token.use-case";
import { RegisterUserUseCase } from "../../application/use-cases/register-user.use-case";
import { ResendOtpUseCase } from "../../application/use-cases/resend-otp.use-case";
import { ResetPasswordUseCase } from "../../application/use-cases/reset-password.use-case";
import { VerificationStatusUseCase } from "../../application/use-cases/verification-status.use-case";
import { VerifyEmailUseCase } from "../../application/use-cases/verify-email.use-case";
import {
  GOOGLE_AUTH_REPOSITORY,
  type IGoogleAuthRepository,
} from "../../domain/repositories/google-auth.repository.interface";
import {
  USER_REPOSITORY,
  type IUserRepository,
} from "../../domain/repositories/user.repository.interface";
import { NodemailerEmailSender } from "../../infrastructure/email/nodemailer-email.sender";
import { PinoAppLogger } from "../../infrastructure/logging/pino-app.logger";
import { RedisAuthSessionStore } from "../../infrastructure/messaging/redis-auth-session.store";
import { RedisErasureActionTokenStore } from "../../infrastructure/messaging/redis-erasure-action-token.store";
import { RedisOAuthStateStore } from "../../infrastructure/messaging/redis-oauth-state.store";
import { RedisPasswordResetStore } from "../../infrastructure/messaging/redis-password-reset.store";
import { RedisVerificationStore } from "../../infrastructure/messaging/redis-verification.store";
import { Argon2PasswordHasher } from "../../infrastructure/security/argon2-password-hasher";
import { CryptoOtpService } from "../../infrastructure/security/crypto-otp.service";
import { GoogleOAuthService } from "../../infrastructure/security/google-oauth.service";
import { JwtAuthTokenService } from "../../infrastructure/security/jwt-auth-token.service";
import { JwtStrategy } from "../../infrastructure/security/jwt.strategy";
import { NodeCryptoService } from "../../infrastructure/security/node-crypto.service";
import { AuthController } from "../../presentation/http/controllers/auth.controller";
import { JwtAuthGuard } from "../../presentation/http/guards/jwt-auth.guard";
import { DatabaseModule } from "../database/database.module";
import { RedisModule } from "../redis/redis.module";

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    JwtModule.register({}),
    PassportModule.register({ defaultStrategy: "jwt" }),
  ],
  controllers: [AuthController],
  providers: [
    {
      provide: PASSWORD_HASHER,
      useClass: Argon2PasswordHasher,
    },
    {
      provide: OTP_SERVICE,
      useClass: CryptoOtpService,
    },
    {
      provide: CRYPTO_SERVICE,
      useClass: NodeCryptoService,
    },
    {
      provide: TOKEN_SERVICE,
      useClass: JwtAuthTokenService,
    },
    RedisVerificationStore,
    {
      provide: VERIFICATION_STORE,
      useExisting: RedisVerificationStore,
    },
    RedisAuthSessionStore,
    {
      provide: AUTH_SESSION_STORE,
      useExisting: RedisAuthSessionStore,
    },
    RedisPasswordResetStore,
    {
      provide: PASSWORD_RESET_STORE,
      useExisting: RedisPasswordResetStore,
    },
    RedisErasureActionTokenStore,
    {
      provide: ERASURE_ACTION_TOKEN_STORE,
      useExisting: RedisErasureActionTokenStore,
    },
    RedisOAuthStateStore,
    {
      provide: OAUTH_STATE_STORE,
      useExisting: RedisOAuthStateStore,
    },
    GoogleOAuthService,
    {
      provide: GOOGLE_OAUTH_CLIENT,
      useExisting: GoogleOAuthService,
    },
    {
      provide: EMAIL_SENDER,
      useClass: NodemailerEmailSender,
    },
    {
      provide: APP_LOGGER,
      useClass: PinoAppLogger,
    },
    {
      provide: RegisterUserUseCase,
      useFactory: (
        userRepository: IUserRepository,
        passwordHasher: IPasswordHasher,
        otpService: IOtpService,
        verificationStore: IVerificationStore,
        emailSender: IEmailSender,
        logger: IAppLogger,
      ) =>
        new RegisterUserUseCase(
          userRepository,
          passwordHasher,
          otpService,
          verificationStore,
          emailSender,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        PASSWORD_HASHER,
        OTP_SERVICE,
        VERIFICATION_STORE,
        EMAIL_SENDER,
        APP_LOGGER,
      ],
    },
    {
      provide: VerifyEmailUseCase,
      useFactory: (
        userRepository: IUserRepository,
        otpService: IOtpService,
        verificationStore: IVerificationStore,
        logger: IAppLogger,
      ) =>
        new VerifyEmailUseCase(
          userRepository,
          otpService,
          verificationStore,
          logger,
        ),
      inject: [USER_REPOSITORY, OTP_SERVICE, VERIFICATION_STORE, APP_LOGGER],
    },
    {
      provide: ResendOtpUseCase,
      useFactory: (
        userRepository: IUserRepository,
        otpService: IOtpService,
        verificationStore: IVerificationStore,
        emailSender: IEmailSender,
        logger: IAppLogger,
      ) =>
        new ResendOtpUseCase(
          userRepository,
          otpService,
          verificationStore,
          emailSender,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        OTP_SERVICE,
        VERIFICATION_STORE,
        EMAIL_SENDER,
        APP_LOGGER,
      ],
    },
    {
      provide: VerificationStatusUseCase,
      useFactory: (
        userRepository: IUserRepository,
        otpService: IOtpService,
        verificationStore: IVerificationStore,
        logger: IAppLogger,
      ) =>
        new VerificationStatusUseCase(
          userRepository,
          otpService,
          verificationStore,
          logger,
        ),
      inject: [USER_REPOSITORY, OTP_SERVICE, VERIFICATION_STORE, APP_LOGGER],
    },
    {
      provide: LoginUseCase,
      useFactory: (
        userRepository: IUserRepository,
        passwordHasher: IPasswordHasher,
        tokenService: ITokenService,
        authSessionStore: IAuthSessionStore,
        otpService: IOtpService,
        erasureActionTokenStore: IErasureActionTokenStore,
        logger: IAppLogger,
      ) =>
        new LoginUseCase(
          userRepository,
          passwordHasher,
          tokenService,
          authSessionStore,
          otpService,
          erasureActionTokenStore,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        PASSWORD_HASHER,
        TOKEN_SERVICE,
        AUTH_SESSION_STORE,
        OTP_SERVICE,
        ERASURE_ACTION_TOKEN_STORE,
        APP_LOGGER,
      ],
    },
    {
      provide: RefreshTokenUseCase,
      useFactory: (
        userRepository: IUserRepository,
        tokenService: ITokenService,
        authSessionStore: IAuthSessionStore,
        logger: IAppLogger,
      ) =>
        new RefreshTokenUseCase(
          userRepository,
          tokenService,
          authSessionStore,
          logger,
        ),
      inject: [USER_REPOSITORY, TOKEN_SERVICE, AUTH_SESSION_STORE, APP_LOGGER],
    },
    {
      provide: LogoutUseCase,
      useFactory: (
        tokenService: ITokenService,
        authSessionStore: IAuthSessionStore,
        logger: IAppLogger,
      ) => new LogoutUseCase(tokenService, authSessionStore, logger),
      inject: [TOKEN_SERVICE, AUTH_SESSION_STORE, APP_LOGGER],
    },
    {
      provide: GetCurrentUserUseCase,
      useFactory: (userRepository: IUserRepository, logger: IAppLogger) =>
        new GetCurrentUserUseCase(userRepository, logger),
      inject: [USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AuthenticateAccessTokenUseCase,
      useFactory: (
        tokenService: ITokenService,
        authSessionStore: IAuthSessionStore,
        userRepository: IUserRepository,
        logger: IAppLogger,
      ) =>
        new AuthenticateAccessTokenUseCase(
          tokenService,
          authSessionStore,
          userRepository,
          logger,
        ),
      inject: [TOKEN_SERVICE, AUTH_SESSION_STORE, USER_REPOSITORY, APP_LOGGER],
    },
    {
      provide: AUTHENTICATE_ACCESS_TOKEN_USE_CASE,
      useExisting: AuthenticateAccessTokenUseCase,
    },
    {
      provide: ForgotPasswordUseCase,
      useFactory: (
        userRepository: IUserRepository,
        otpService: IOtpService,
        passwordResetStore: IPasswordResetStore,
        emailSender: IEmailSender,
        logger: IAppLogger,
        configService: ConfigService,
      ) => {
        const rawTtl = configService
          .get<string>("PASSWORD_RESET_TTL_SECONDS")
          ?.trim();
        const parsedTtl =
          rawTtl && /^\d+$/.test(rawTtl) ? Number.parseInt(rawTtl, 10) : 900;

        return new ForgotPasswordUseCase(
          userRepository,
          otpService,
          passwordResetStore,
          emailSender,
          logger,
          {
            frontendOrigin: configService.get<string>("FRONTEND_ORIGIN"),
            resetTtlSeconds: parsedTtl > 0 ? parsedTtl : 900,
          },
        );
      },
      inject: [
        USER_REPOSITORY,
        OTP_SERVICE,
        PASSWORD_RESET_STORE,
        EMAIL_SENDER,
        APP_LOGGER,
        ConfigService,
      ],
    },
    {
      provide: ResetPasswordUseCase,
      useFactory: (
        userRepository: IUserRepository,
        otpService: IOtpService,
        passwordHasher: IPasswordHasher,
        passwordResetStore: IPasswordResetStore,
        authSessionStore: IAuthSessionStore,
        tokenService: ITokenService,
        logger: IAppLogger,
      ) =>
        new ResetPasswordUseCase(
          userRepository,
          otpService,
          passwordHasher,
          passwordResetStore,
          authSessionStore,
          tokenService,
          logger,
        ),
      inject: [
        USER_REPOSITORY,
        OTP_SERVICE,
        PASSWORD_HASHER,
        PASSWORD_RESET_STORE,
        AUTH_SESSION_STORE,
        TOKEN_SERVICE,
        APP_LOGGER,
      ],
    },
    {
      provide: InitiateGoogleAuthUseCase,
      useFactory: (
        googleOAuthClient: IGoogleOAuthClient,
        oauthStateStore: IOAuthStateStore,
        otpService: IOtpService,
        cryptoService: ICryptoService,
      ) =>
        new InitiateGoogleAuthUseCase(
          googleOAuthClient,
          oauthStateStore,
          otpService,
          cryptoService,
        ),
      inject: [
        GOOGLE_OAUTH_CLIENT,
        OAUTH_STATE_STORE,
        OTP_SERVICE,
        CRYPTO_SERVICE,
      ],
    },
    {
      provide: HandleGoogleCallbackUseCase,
      useFactory: (
        googleOAuthClient: IGoogleOAuthClient,
        oauthStateStore: IOAuthStateStore,
        otpService: IOtpService,
        googleAuthRepository: IGoogleAuthRepository,
        tokenService: ITokenService,
        authSessionStore: IAuthSessionStore,
        logger: IAppLogger,
        verificationStore: IVerificationStore,
        cryptoService: ICryptoService,
      ) =>
        new HandleGoogleCallbackUseCase(
          googleOAuthClient,
          oauthStateStore,
          otpService,
          googleAuthRepository,
          tokenService,
          authSessionStore,
          logger,
          verificationStore,
          cryptoService,
        ),
      inject: [
        GOOGLE_OAUTH_CLIENT,
        OAUTH_STATE_STORE,
        OTP_SERVICE,
        GOOGLE_AUTH_REPOSITORY,
        TOKEN_SERVICE,
        AUTH_SESSION_STORE,
        APP_LOGGER,
        VERIFICATION_STORE,
        CRYPTO_SERVICE,
      ],
    },
    JwtStrategy,
    JwtAuthGuard,
  ],
  exports: [
    RegisterUserUseCase,
    VerifyEmailUseCase,
    ResendOtpUseCase,
    VerificationStatusUseCase,
    LoginUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    GetCurrentUserUseCase,
    AuthenticateAccessTokenUseCase,
    AUTHENTICATE_ACCESS_TOKEN_USE_CASE,
    ForgotPasswordUseCase,
    ResetPasswordUseCase,
    InitiateGoogleAuthUseCase,
    HandleGoogleCallbackUseCase,
    AUTH_SESSION_STORE,
    OTP_SERVICE,
    PASSWORD_HASHER,
    TOKEN_SERVICE,
    ERASURE_ACTION_TOKEN_STORE,
    RedisErasureActionTokenStore,
    JwtAuthGuard,
    PassportModule,
  ],
})
export class AuthModule {}
