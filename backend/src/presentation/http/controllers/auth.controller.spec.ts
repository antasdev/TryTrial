import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import type { Response } from "express";
import { ForgotPasswordUseCase } from "../../../application/use-cases/forgot-password.use-case";
import { GetCurrentUserUseCase } from "../../../application/use-cases/get-current-user.use-case";
import { HandleGoogleCallbackUseCase } from "../../../application/use-cases/handle-google-callback.use-case";
import { InitiateGoogleAuthUseCase } from "../../../application/use-cases/initiate-google-auth.use-case";
import { LoginUseCase } from "../../../application/use-cases/login.use-case";
import { LogoutUseCase } from "../../../application/use-cases/logout.use-case";
import { RefreshTokenUseCase } from "../../../application/use-cases/refresh-token.use-case";
import { RegisterUserUseCase } from "../../../application/use-cases/register-user.use-case";
import { ResendOtpUseCase } from "../../../application/use-cases/resend-otp.use-case";
import { ResetPasswordUseCase } from "../../../application/use-cases/reset-password.use-case";
import { VerificationStatusUseCase } from "../../../application/use-cases/verification-status.use-case";
import { VerifyEmailUseCase } from "../../../application/use-cases/verify-email.use-case";
import { AccountStatus } from "../../../domain/enums/account-status.enum";
import { UserRole } from "../../../domain/enums/user-role.enum";
import {
  AccessTokenUnauthorizedException,
  AccountSuspendedException,
  CsrfTokenInvalidException,
  RefreshTokenInvalidException,
  RefreshTokenReuseDetectedException,
} from "../../../domain/exceptions/domain.exception";
import type { RequestWithMeta } from "../interceptors/request-id.interceptor";
import type { RequestWithCookies } from "../security/csrf-origin.validator";
import { AuthController } from "./auth.controller";

describe("AuthController", () => {
  let controller: AuthController;
  let registerUserUseCase: jest.Mocked<Pick<RegisterUserUseCase, "execute">>;
  let verifyEmailUseCase: jest.Mocked<Pick<VerifyEmailUseCase, "execute">>;
  let resendOtpUseCase: jest.Mocked<Pick<ResendOtpUseCase, "execute">>;
  let verificationStatusUseCase: jest.Mocked<
    Pick<VerificationStatusUseCase, "execute">
  >;
  let loginUseCase: jest.Mocked<Pick<LoginUseCase, "execute">>;
  let refreshTokenUseCase: jest.Mocked<Pick<RefreshTokenUseCase, "execute">>;
  let logoutUseCase: jest.Mocked<Pick<LogoutUseCase, "execute">>;
  let getCurrentUserUseCase: jest.Mocked<
    Pick<GetCurrentUserUseCase, "execute">
  >;
  let forgotPasswordUseCase: jest.Mocked<
    Pick<ForgotPasswordUseCase, "execute">
  >;
  let resetPasswordUseCase: jest.Mocked<Pick<ResetPasswordUseCase, "execute">>;
  let initiateGoogleAuthUseCase: jest.Mocked<
    Pick<InitiateGoogleAuthUseCase, "execute">
  >;
  let handleGoogleCallbackUseCase: jest.Mocked<
    Pick<HandleGoogleCallbackUseCase, "execute">
  >;
  let configValues: Record<string, string | undefined>;
  let configService: { get: jest.Mock };

  beforeEach(async () => {
    registerUserUseCase = {
      execute: jest.fn().mockResolvedValue({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.PENDING_VERIFICATION,
        verificationToken: "opaque-token",
        verificationTokenExpiresInSeconds: 600,
        otpSent: true,
        otpExpiresInSeconds: 600,
        resendCooldownSeconds: 60,
      }),
    };

    verifyEmailUseCase = {
      execute: jest.fn().mockResolvedValue({
        userId: "550e8400-e29b-41d4-a716-446655440000",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: "2026-12-14T12:00:00.000Z",
      }),
    };

    resendOtpUseCase = {
      execute: jest.fn().mockResolvedValue({
        otpSent: true,
        otpExpiresInSeconds: 600,
        resendCooldownSeconds: 60,
      }),
    };

    verificationStatusUseCase = {
      execute: jest.fn().mockResolvedValue({
        status: AccountStatus.PENDING_VERIFICATION,
        isVerified: false,
        emailVerifiedAt: null,
        resendAvailableAt: "2026-12-14T12:01:00.000Z",
      }),
    };

    loginUseCase = {
      execute: jest.fn().mockResolvedValue({
        response: {
          accessToken: "jwt-access-token",
          expiresInSeconds: 900,
          user: {
            id: "550e8400-e29b-41d4-a716-446655440000",
            email: "rahul@example.com",
            role: UserRole.USER,
            status: AccountStatus.ACTIVE,
            userName: "rahul_kerala",
            displayName: "Rahul Menon",
            hasPlayerProfile: false,
            activeClubMembership: null,
          },
        },
        refreshToken: "jwt-refresh-token",
        refreshExpiresInSeconds: 604800,
        csrfToken: "csrf-token-value",
      }),
    };

    refreshTokenUseCase = {
      execute: jest.fn().mockResolvedValue({
        accessToken: "rotated-access-jwt",
        accessExpiresInSeconds: 900,
        refreshToken: "rotated-refresh-jwt",
        refreshExpiresInSeconds: 604800,
        csrfToken: "rotated-csrf-token-value",
      }),
    };

    logoutUseCase = {
      execute: jest.fn().mockResolvedValue({
        loggedOut: true,
      }),
    };

    getCurrentUserUseCase = {
      execute: jest.fn().mockResolvedValue({
        id: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date("2026-12-10T08:05:00.000Z"),
        blockedAt: null,
        erasureRequestedAt: null,
        erasureScheduledAt: null,
        erasureCancelledAt: null,
        erasureCompletedAt: null,
        createdAt: new Date("2026-12-10T08:00:00.000Z"),
        updatedAt: new Date("2026-12-14T09:30:00.000Z"),
        profile: {
          id: "profile-uuid-1",
          userId: "550e8400-e29b-41d4-a716-446655440000",
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          phoneNo: null,
          dateOfBirth: null,
          profileImage: "https://cdn.trytrial.app/avatars/rahul.png",
          bio: null,
          location: "Kochi, Kerala",
          showOnlineStatus: true,
          lastSeenAt: null,
          createdAt: new Date("2026-12-10T08:00:00.000Z"),
          updatedAt: new Date("2026-12-14T09:30:00.000Z"),
        },
      }),
    };

    forgotPasswordUseCase = {
      execute: jest.fn().mockResolvedValue({
        requested: true,
        message:
          "If an account with that email exists, password reset instructions have been sent.",
      }),
    };

    resetPasswordUseCase = {
      execute: jest.fn().mockResolvedValue({
        passwordReset: true,
        message:
          "Your password has been reset. Please sign in with your new password.",
      }),
    };

    initiateGoogleAuthUseCase = {
      execute: jest.fn().mockResolvedValue({
        authorizationUrl:
          "https://accounts.google.com/o/oauth2/v2/auth?state=s1",
        stateCookieValue: "cookie-binding-token",
        stateCookieMaxAgeSeconds: 600,
      }),
    };

    handleGoogleCallbackUseCase = {
      execute: jest.fn().mockResolvedValue({
        loginResult: {
          response: {
            accessToken: "jwt-access-google",
            expiresInSeconds: 900,
            user: {
              id: "550e8400-e29b-41d4-a716-446655440000",
              email: "rahul@example.com",
              role: UserRole.USER,
              status: AccountStatus.ACTIVE,
              userName: "rahul",
              displayName: "Rahul Menon",
              hasPlayerProfile: false,
              activeClubMembership: null,
            },
          },
          refreshToken: "jwt-refresh-google",
          refreshExpiresInSeconds: 604800,
          csrfToken: "csrf-google",
        },
        isNewUser: true,
        redirectPath: "/passport",
      }),
    };

    configValues = {
      NODE_ENV: "test",
      FRONTEND_ORIGIN: "http://localhost:5173",
    };
    configService = {
      get: jest.fn((key: string) => configValues[key]),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: RegisterUserUseCase,
          useValue: registerUserUseCase,
        },
        {
          provide: VerifyEmailUseCase,
          useValue: verifyEmailUseCase,
        },
        {
          provide: ResendOtpUseCase,
          useValue: resendOtpUseCase,
        },
        {
          provide: VerificationStatusUseCase,
          useValue: verificationStatusUseCase,
        },
        {
          provide: LoginUseCase,
          useValue: loginUseCase,
        },
        {
          provide: RefreshTokenUseCase,
          useValue: refreshTokenUseCase,
        },
        {
          provide: LogoutUseCase,
          useValue: logoutUseCase,
        },
        {
          provide: GetCurrentUserUseCase,
          useValue: getCurrentUserUseCase,
        },
        {
          provide: ForgotPasswordUseCase,
          useValue: forgotPasswordUseCase,
        },
        {
          provide: ResetPasswordUseCase,
          useValue: resetPasswordUseCase,
        },
        {
          provide: InitiateGoogleAuthUseCase,
          useValue: initiateGoogleAuthUseCase,
        },
        {
          provide: HandleGoogleCallbackUseCase,
          useValue: handleGoogleCallbackUseCase,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it("delegates registration to RegisterUserUseCase and returns standard envelope", async () => {
    const request = { requestId: "req-uuid-123" } as RequestWithMeta;

    const response = await controller.register(
      {
        email: "rahul@example.com",
        password: "StrongPassword!123",
        userName: "rahul_kerala",
        displayName: "Rahul Menon",
      },
      request,
    );

    expect(registerUserUseCase.execute).toHaveBeenCalledWith({
      email: "rahul@example.com",
      password: "StrongPassword!123",
      userName: "rahul_kerala",
      displayName: "Rahul Menon",
    });
    expect(response.success).toBe(true);
    expect(response.data.status).toBe(AccountStatus.PENDING_VERIFICATION);
    expect(response.data.role).toBe(UserRole.USER);
    expect(response.meta.requestId).toBe("req-uuid-123");
    expect(typeof response.meta.timestamp).toBe("string");
  });

  it("delegates email verification to VerifyEmailUseCase and returns standard envelope", async () => {
    const request = { requestId: "req-verify-456" } as RequestWithMeta;

    const response = await controller.verifyEmail(
      {
        email: "rahul@example.com",
        otp: "482910",
      },
      request,
    );

    expect(verifyEmailUseCase.execute).toHaveBeenCalledWith({
      email: "rahul@example.com",
      otp: "482910",
    });
    expect(response).toMatchObject({
      success: true,
      data: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: "2026-12-14T12:00:00.000Z",
      },
      meta: {
        requestId: "req-verify-456",
      },
    });
  });

  it("delegates OTP resend to ResendOtpUseCase and returns standard envelope", async () => {
    const request = { requestId: "req-resend-789" } as RequestWithMeta;

    const response = await controller.resendOtp(
      {
        email: "rahul@example.com",
      },
      request,
    );

    expect(resendOtpUseCase.execute).toHaveBeenCalledWith({
      email: "rahul@example.com",
    });
    expect(response).toMatchObject({
      success: true,
      data: {
        otpSent: true,
        otpExpiresInSeconds: 600,
        resendCooldownSeconds: 60,
      },
      meta: {
        requestId: "req-resend-789",
      },
    });
  });

  it("delegates verification status lookup to VerificationStatusUseCase and returns standard envelope", async () => {
    const request = { requestId: "req-status-321" } as RequestWithMeta;

    const response = await controller.verificationStatus(
      {
        verificationToken: "opaque-status-token-123456",
      },
      request,
    );

    expect(verificationStatusUseCase.execute).toHaveBeenCalledWith({
      verificationToken: "opaque-status-token-123456",
    });
    expect(response).toMatchObject({
      success: true,
      data: {
        status: AccountStatus.PENDING_VERIFICATION,
        isVerified: false,
        emailVerifiedAt: null,
        resendAvailableAt: "2026-12-14T12:01:00.000Z",
      },
      meta: {
        requestId: "req-status-321",
      },
    });
  });

  it("delegates login to LoginUseCase, sets HttpOnly refresh + CSRF cookies, and excludes refresh/csrf tokens from body", async () => {
    const request = { requestId: "req-login-123" } as RequestWithMeta;
    const cookieMock = jest.fn();
    const expressResponse = {
      cookie: cookieMock,
    } as unknown as Response;

    const response = await controller.login(
      {
        email: "rahul@example.com",
        password: "StrongPassword!123",
      },
      request,
      expressResponse,
    );

    expect(loginUseCase.execute).toHaveBeenCalledWith({
      email: "rahul@example.com",
      password: "StrongPassword!123",
    });
    expect(cookieMock).toHaveBeenNthCalledWith(
      1,
      "refreshToken",
      "jwt-refresh-token",
      {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/api/v1/auth",
        maxAge: 604800 * 1000,
      },
    );
    expect(cookieMock).toHaveBeenNthCalledWith(
      2,
      "XSRF-TOKEN",
      "csrf-token-value",
      {
        httpOnly: false,
        secure: false,
        sameSite: "lax",
        path: "/",
        maxAge: 604800 * 1000,
      },
    );
    expect(response).toMatchObject({
      success: true,
      data: {
        accessToken: "jwt-access-token",
        expiresInSeconds: 900,
        user: {
          id: "550e8400-e29b-41d4-a716-446655440000",
          email: "rahul@example.com",
          role: UserRole.USER,
          status: AccountStatus.ACTIVE,
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          hasPlayerProfile: false,
          activeClubMembership: null,
        },
      },
      meta: {
        requestId: "req-login-123",
      },
    });
    expect("refreshToken" in response.data).toBe(false);
    expect("csrfToken" in response.data).toBe(false);
  });

  it("applies COOKIE_SECURE and COOKIE_DOMAIN overrides to auth cookies", async () => {
    forgotPasswordUseCase = {
      execute: jest.fn().mockResolvedValue({
        requested: true,
        message:
          "If an account with that email exists, password reset instructions have been sent.",
      }),
    };

    resetPasswordUseCase = {
      execute: jest.fn().mockResolvedValue({
        passwordReset: true,
        message:
          "Your password has been reset. Please sign in with your new password.",
      }),
    };

    initiateGoogleAuthUseCase = {
      execute: jest.fn().mockResolvedValue({
        authorizationUrl:
          "https://accounts.google.com/o/oauth2/v2/auth?state=s1",
        stateCookieValue: "cookie-binding-token",
        stateCookieMaxAgeSeconds: 600,
      }),
    };

    handleGoogleCallbackUseCase = {
      execute: jest.fn().mockResolvedValue({
        loginResult: {
          response: {
            accessToken: "jwt-access-google",
            expiresInSeconds: 900,
            user: {
              id: "550e8400-e29b-41d4-a716-446655440000",
              email: "rahul@example.com",
              role: UserRole.USER,
              status: AccountStatus.ACTIVE,
              userName: "rahul",
              displayName: "Rahul Menon",
              hasPlayerProfile: false,
              activeClubMembership: null,
            },
          },
          refreshToken: "jwt-refresh-google",
          refreshExpiresInSeconds: 604800,
          csrfToken: "csrf-google",
        },
        isNewUser: true,
        redirectPath: "/passport",
      }),
    };

    configValues = {
      NODE_ENV: "development",
      COOKIE_SECURE: "true",
      COOKIE_DOMAIN: "api.trytrial.app",
    };
    const request = { requestId: "req-login-456" } as RequestWithMeta;
    const cookieMock = jest.fn();
    const expressResponse = {
      cookie: cookieMock,
    } as unknown as Response;

    await controller.login(
      {
        email: "rahul@example.com",
        password: "StrongPassword!123",
      },
      request,
      expressResponse,
    );

    expect(cookieMock).toHaveBeenNthCalledWith(
      1,
      "refreshToken",
      "jwt-refresh-token",
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        domain: "api.trytrial.app",
      }),
    );
    expect(cookieMock).toHaveBeenNthCalledWith(
      2,
      "XSRF-TOKEN",
      "csrf-token-value",
      expect.objectContaining({
        httpOnly: false,
        secure: true,
        domain: "api.trytrial.app",
      }),
    );
  });

  it("rotates refresh and CSRF cookies on valid POST /auth/refresh and returns access token envelope only", async () => {
    const request = {
      requestId: "req-refresh-123",
      headers: {
        origin: "http://localhost:5173",
        "x-csrf-token": "csrf-cookie-token-1234",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;
    const cookieMock = jest.fn();
    const clearCookieMock = jest.fn();
    const expressResponse = {
      cookie: cookieMock,
      clearCookie: clearCookieMock,
    } as unknown as Response;

    const response = await controller.refresh(request, expressResponse);

    expect(refreshTokenUseCase.execute).toHaveBeenCalledWith({
      refreshToken: "cookie-refresh-jwt",
    });
    expect(cookieMock).toHaveBeenNthCalledWith(
      1,
      "refreshToken",
      "rotated-refresh-jwt",
      {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/api/v1/auth",
        maxAge: 604800 * 1000,
      },
    );
    expect(cookieMock).toHaveBeenNthCalledWith(
      2,
      "XSRF-TOKEN",
      "rotated-csrf-token-value",
      {
        httpOnly: false,
        secure: false,
        sameSite: "lax",
        path: "/",
        maxAge: 604800 * 1000,
      },
    );
    expect(clearCookieMock).not.toHaveBeenCalled();
    expect(response).toMatchObject({
      success: true,
      data: {
        accessToken: "rotated-access-jwt",
        expiresInSeconds: 900,
      },
      meta: {
        requestId: "req-refresh-123",
      },
    });
    expect("refreshToken" in response.data).toBe(false);
    expect("csrfToken" in response.data).toBe(false);
  });

  it("clears auth cookies on invalid, reused, or suspended refresh failures, but preserves cookies on CSRF or infra errors", async () => {
    const validRequest = {
      requestId: "req-refresh-err",
      headers: {
        origin: "http://localhost:5173",
        "x-csrf-token": "csrf-cookie-token-1234",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;

    const clearCookieMock = jest.fn();
    const expressResponse = {
      cookie: jest.fn(),
      clearCookie: clearCookieMock,
    } as unknown as Response;

    for (const domainError of [
      new RefreshTokenInvalidException(),
      new RefreshTokenReuseDetectedException(),
      new AccountSuspendedException(),
    ]) {
      clearCookieMock.mockClear();
      refreshTokenUseCase.execute.mockRejectedValueOnce(domainError);

      await expect(
        controller.refresh(validRequest, expressResponse),
      ).rejects.toThrow(domainError);
      expect(clearCookieMock).toHaveBeenNthCalledWith(1, "refreshToken", {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/api/v1/auth",
      });
      expect(clearCookieMock).toHaveBeenNthCalledWith(2, "XSRF-TOKEN", {
        httpOnly: false,
        secure: false,
        sameSite: "lax",
        path: "/",
      });
    }

    clearCookieMock.mockClear();
    refreshTokenUseCase.execute.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );
    await expect(
      controller.refresh(validRequest, expressResponse),
    ).rejects.toThrow("Redis unavailable");
    expect(clearCookieMock).not.toHaveBeenCalled();

    const badCsrfRequest = {
      requestId: "req-refresh-csrf",
      headers: {
        origin: "http://localhost:5173",
        "x-csrf-token": "wrong-csrf-token-value",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;
    await expect(
      controller.refresh(badCsrfRequest, expressResponse),
    ).rejects.toBeInstanceOf(CsrfTokenInvalidException);
    expect(clearCookieMock).not.toHaveBeenCalled();
  });

  it("validates CSRF/Origin on POST /auth/logout, delegates to LogoutUseCase, clears auth cookies, and returns standard envelope", async () => {
    const request = {
      requestId: "req-logout-123",
      headers: {
        origin: "http://localhost:5173",
        "x-csrf-token": "csrf-cookie-token-1234",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;
    const clearCookieMock = jest.fn();
    const expressResponse = {
      clearCookie: clearCookieMock,
    } as unknown as Response;

    const response = await controller.logout(request, expressResponse);

    expect(logoutUseCase.execute).toHaveBeenCalledWith({
      refreshToken: "cookie-refresh-jwt",
    });
    expect(clearCookieMock).toHaveBeenNthCalledWith(1, "refreshToken", {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/api/v1/auth",
    });
    expect(clearCookieMock).toHaveBeenNthCalledWith(2, "XSRF-TOKEN", {
      httpOnly: false,
      secure: false,
      sameSite: "lax",
      path: "/",
    });
    expect(response).toMatchObject({
      success: true,
      data: { loggedOut: true },
      meta: { requestId: "req-logout-123" },
    });
  });

  it("preserves auth cookies on logout CSRF/Origin failures and Redis failures", async () => {
    const clearCookieMock = jest.fn();
    const expressResponse = {
      clearCookie: clearCookieMock,
    } as unknown as Response;

    const badOriginRequest = {
      requestId: "req-logout-origin",
      headers: {
        origin: "https://evil.example.com",
        "x-csrf-token": "csrf-cookie-token-1234",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;

    await expect(
      controller.logout(badOriginRequest, expressResponse),
    ).rejects.toBeInstanceOf(CsrfTokenInvalidException);
    expect(logoutUseCase.execute).not.toHaveBeenCalled();
    expect(clearCookieMock).not.toHaveBeenCalled();

    const validRequest = {
      requestId: "req-logout-redis-err",
      headers: {
        origin: "http://localhost:5173",
        "x-csrf-token": "csrf-cookie-token-1234",
      },
      cookies: {
        refreshToken: "cookie-refresh-jwt",
        "XSRF-TOKEN": "csrf-cookie-token-1234",
      },
    } as unknown as RequestWithMeta & RequestWithCookies;

    logoutUseCase.execute.mockRejectedValueOnce(new Error("Redis unavailable"));
    await expect(
      controller.logout(validRequest, expressResponse),
    ).rejects.toThrow("Redis unavailable");
    expect(clearCookieMock).not.toHaveBeenCalled();
  });

  it("returns sanitized CurrentUserResponseDto envelope from GET /auth/me", async () => {
    const request = {
      requestId: "req-me-123",
      user: {
        userId: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
      },
    } as unknown as RequestWithMeta & {
      user?: {
        userId: string;
        email: string;
        role: UserRole;
        status: AccountStatus;
      };
    };

    const response = await controller.me(request);

    expect(getCurrentUserUseCase.execute).toHaveBeenCalledWith({
      userId: "550e8400-e29b-41d4-a716-446655440000",
    });
    expect(response).toMatchObject({
      success: true,
      data: {
        id: "550e8400-e29b-41d4-a716-446655440000",
        email: "rahul@example.com",
        role: UserRole.USER,
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: "2026-12-10T08:05:00.000Z",
        profile: {
          userName: "rahul_kerala",
          displayName: "Rahul Menon",
          profileImageUrl: "https://cdn.trytrial.app/avatars/rahul.png",
          location: "Kochi, Kerala",
          showOnlineStatus: true,
        },
        hasPlayerProfile: false,
        activeClubMembership: null,
      },
      meta: {
        requestId: "req-me-123",
      },
    });
  });

  it("throws AccessTokenUnauthorizedException when request.user is missing on me()", async () => {
    const request = { requestId: "req-me-unauth" };

    await expect(controller.me(request)).rejects.toBeInstanceOf(
      AccessTokenUnauthorizedException,
    );
    expect(getCurrentUserUseCase.execute).not.toHaveBeenCalled();
  });

  it("delegates forgot-password to ForgotPasswordUseCase and returns generic envelope", async () => {
    const request = { requestId: "req-forgot-123" } as RequestWithMeta;

    const response = await controller.forgotPassword(
      { email: "rahul@example.com" },
      request,
    );

    expect(forgotPasswordUseCase.execute).toHaveBeenCalledWith({
      email: "rahul@example.com",
    });
    expect(response.success).toBe(true);
    expect(response.data.requested).toBe(true);
    expect(response.meta.requestId).toBe("req-forgot-123");
  });

  it("delegates reset-password to ResetPasswordUseCase and returns safe envelope", async () => {
    const request = { requestId: "req-reset-123" } as RequestWithMeta;

    const response = await controller.resetPassword(
      {
        token: "valid_reset_token_123456",
        newPassword: "NewStrongPassword!123",
      },
      request,
    );

    expect(resetPasswordUseCase.execute).toHaveBeenCalledWith({
      token: "valid_reset_token_123456",
      newPassword: "NewStrongPassword!123",
    });
    expect(response).toMatchObject({
      success: true,
      data: { passwordReset: true },
      meta: { requestId: "req-reset-123" },
    });
  });

  it("initiates Google OAuth by setting HttpOnly state cookie and redirecting 302", async () => {
    const response = {
      cookie: jest.fn(),
      redirect: jest.fn(),
    } as unknown as Response;

    await controller.initiateGoogleAuth(response, "/passport");

    expect(initiateGoogleAuthUseCase.execute).toHaveBeenCalledWith({
      redirectPath: "/passport",
    });
    expect(response.cookie).toHaveBeenCalledWith(
      "trytrial_oauth_state",
      "cookie-binding-token",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/api/v1/auth/google",
        maxAge: 600_000,
      }),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      302,
      "https://accounts.google.com/o/oauth2/v2/auth?state=s1",
    );
  });

  it("completes Google OAuth callback by setting auth cookies and redirecting cleanly to frontend callback", async () => {
    const request = {
      requestId: "req-google-cb",
      cookies: { trytrial_oauth_state: "cookie-binding-token" },
    } as unknown as RequestWithMeta & RequestWithCookies;
    const response = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
      redirect: jest.fn(),
    } as unknown as Response;

    await controller.handleGoogleCallback(
      request,
      response,
      "auth-code",
      "oauth-state",
    );

    expect(response.clearCookie).toHaveBeenCalledWith(
      "trytrial_oauth_state",
      expect.objectContaining({
        httpOnly: true,
        path: "/api/v1/auth/google",
      }),
    );
    expect(response.cookie).toHaveBeenCalledWith(
      "refreshToken",
      "jwt-refresh-google",
      expect.objectContaining({ httpOnly: true, path: "/api/v1/auth" }),
    );
    expect(response.cookie).toHaveBeenCalledWith(
      "XSRF-TOKEN",
      "csrf-google",
      expect.objectContaining({ httpOnly: false, path: "/" }),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      302,
      "http://localhost:5173/auth/google/callback?redirect=%2Fpassport",
    );
  });

  it("redirects Google callback failures safely to /login?oauthError and clears auth cookies on suspended user", async () => {
    handleGoogleCallbackUseCase.execute.mockRejectedValueOnce(
      new AccountSuspendedException(),
    );
    const request = {
      cookies: { trytrial_oauth_state: "cookie-binding-token" },
    } as unknown as RequestWithMeta & RequestWithCookies;
    const response = {
      clearCookie: jest.fn(),
      redirect: jest.fn(),
    } as unknown as Response;

    await controller.handleGoogleCallback(
      request,
      response,
      "auth-code",
      "oauth-state",
    );

    expect(response.clearCookie).toHaveBeenCalledWith(
      "refreshToken",
      expect.objectContaining({ path: "/api/v1/auth" }),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      302,
      "http://localhost:5173/login?oauthError=ACCOUNT_SUSPENDED",
    );
  });
});
