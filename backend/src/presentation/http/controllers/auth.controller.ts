import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Optional,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UsePipes,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { ZodValidationPipe } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import type { AuthenticatedUser } from "../../../application/dto/authenticated-user.dto";
import type { ForgotPasswordResult } from "../../../application/dto/forgot-password.dto";
import type { LogoutResult } from "../../../application/dto/logout.dto";
import type { RegisterUserResult } from "../../../application/dto/register-user.dto";
import type { ResendOtpResult } from "../../../application/dto/resend-otp.dto";
import type { ResetPasswordResult } from "../../../application/dto/reset-password.dto";
import type { VerificationStatusResult } from "../../../application/dto/verification-status.dto";
import type { VerifyEmailResult } from "../../../application/dto/verify-email.dto";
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
import {
  AccessTokenUnauthorizedException,
  AccountInactiveException,
  AccountSuspendedException,
  DomainException,
  GoogleAuthFailedException,
  RefreshTokenInvalidException,
  RefreshTokenReuseDetectedException,
} from "../../../domain/exceptions/domain.exception";
import { resolveStoragePublicBaseUrl } from "../../../infrastructure/storage/storage-config.util";
import { ForgotPasswordRequestDto } from "../dto/forgot-password-request.dto";
import { LoginRequestDto } from "../dto/login-request.dto";
import { RegisterRequestDto } from "../dto/register-request.dto";
import { ResendOtpRequestDto } from "../dto/resend-otp-request.dto";
import { ResetPasswordRequestDto } from "../dto/reset-password-request.dto";
import { VerificationStatusRequestDto } from "../dto/verification-status-request.dto";
import { VerifyEmailRequestDto } from "../dto/verify-email-request.dto";
import { JwtAuthGuard } from "../guards/jwt-auth.guard";
import type { RequestWithMeta } from "../interceptors/request-id.interceptor";
import {
  AuthResponseMapper,
  type LoginResponseDto,
  type RefreshResponseDto,
} from "../mappers/auth-response.mapper";
import {
  type CurrentUserResponseDto,
  UserResponseMapper,
} from "../mappers/user-response.mapper";
import {
  CsrfOriginValidator,
  parseAllowedOrigins,
  type RequestWithCookies,
} from "../security/csrf-origin.validator";

const OAUTH_STATE_COOKIE_NAME = "trytrial_oauth_state";

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  meta: {
    requestId: string;
    timestamp: string;
  };
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly registerUserUseCase: RegisterUserUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly resendOtpUseCase: ResendOtpUseCase,
    private readonly verificationStatusUseCase: VerificationStatusUseCase,
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly getCurrentUserUseCase: GetCurrentUserUseCase,
    private readonly forgotPasswordUseCase: ForgotPasswordUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    private readonly initiateGoogleAuthUseCase?: InitiateGoogleAuthUseCase,
    @Optional()
    private readonly handleGoogleCallbackUseCase?: HandleGoogleCallbackUseCase,
  ) {}

  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(ZodValidationPipe)
  async register(
    @Body() body: RegisterRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<RegisterUserResult>> {
    const data = await this.registerUserUseCase.execute({
      email: body.email,
      password: body.password,
      userName: body.userName,
      displayName: body.displayName,
    });

    return this.buildEnvelope(data, request);
  }

  @Post("verify-email")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async verifyEmail(
    @Body() body: VerifyEmailRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<VerifyEmailResult>> {
    const data = await this.verifyEmailUseCase.execute({
      email: body.email,
      otp: body.otp,
    });

    return this.buildEnvelope(data, request);
  }

  @Post("resend-otp")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async resendOtp(
    @Body() body: ResendOtpRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<ResendOtpResult>> {
    const data = await this.resendOtpUseCase.execute({
      email: body.email,
    });

    return this.buildEnvelope(data, request);
  }

  @Post("verification-status")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async verificationStatus(
    @Body() body: VerificationStatusRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<VerificationStatusResult>> {
    const data = await this.verificationStatusUseCase.execute({
      verificationToken: body.verificationToken,
    });

    return this.buildEnvelope(data, request);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @UsePipes(ZodValidationPipe)
  async login(
    @Body() body: LoginRequestDto,
    @Req() request: RequestWithMeta,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccessEnvelope<LoginResponseDto>> {
    const result = await this.loginUseCase.execute({
      email: body.email,
      password: body.password,
    });

    this.setAuthCookies(
      response,
      result.refreshToken,
      result.csrfToken,
      result.refreshExpiresInSeconds,
    );

    return this.buildEnvelope(
      AuthResponseMapper.toLoginResponse(result),
      request,
    );
  }

  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: RequestWithMeta & RequestWithCookies,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccessEnvelope<RefreshResponseDto>> {
    CsrfOriginValidator.validate(
      request,
      this.configService?.get<string>("FRONTEND_ORIGIN"),
    );

    const refreshToken = this.extractRefreshTokenCookie(request);

    try {
      const result = await this.refreshTokenUseCase.execute({
        refreshToken,
      });

      this.setAuthCookies(
        response,
        result.refreshToken,
        result.csrfToken,
        result.refreshExpiresInSeconds,
      );

      return this.buildEnvelope(
        AuthResponseMapper.toRefreshResponse(result),
        request,
      );
    } catch (error) {
      if (this.shouldClearCookiesOnError(error)) {
        this.clearAuthCookies(response);
      }
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: RequestWithMeta & RequestWithCookies,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiSuccessEnvelope<LogoutResult>> {
    CsrfOriginValidator.validate(
      request,
      this.configService?.get<string>("FRONTEND_ORIGIN"),
    );

    const refreshToken = this.extractRefreshTokenCookie(request);
    const data = await this.logoutUseCase.execute({
      refreshToken,
    });

    this.clearAuthCookies(response);
    return this.buildEnvelope(data, request);
  }

  @Post("forgot-password")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async forgotPassword(
    @Body() body: ForgotPasswordRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<ForgotPasswordResult>> {
    const data = await this.forgotPasswordUseCase.execute({
      email: body.email,
    });

    return this.buildEnvelope(data, request);
  }

  @Post("reset-password")
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UsePipes(ZodValidationPipe)
  async resetPassword(
    @Body() body: ResetPasswordRequestDto,
    @Req() request: RequestWithMeta,
  ): Promise<ApiSuccessEnvelope<ResetPasswordResult>> {
    const data = await this.resetPasswordUseCase.execute({
      token: body.token,
      newPassword: body.newPassword,
    });

    return this.buildEnvelope(data, request);
  }

  @Get("me")
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  async me(
    @Req() request: { requestId?: string; user?: AuthenticatedUser },
  ): Promise<ApiSuccessEnvelope<CurrentUserResponseDto>> {
    const userId = request.user?.userId;
    if (!userId) {
      throw new AccessTokenUnauthorizedException();
    }

    const userEntity = await this.getCurrentUserUseCase.execute({ userId });
    return this.buildEnvelope(
      UserResponseMapper.toCurrentUserResponse(
        userEntity,
        resolveStoragePublicBaseUrl(this.configService),
      ),
      request,
    );
  }

  @Get("google")
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async initiateGoogleAuth(
    @Res() response: Response,
    @Query("redirect") redirectPath?: string,
  ): Promise<void> {
    if (!this.initiateGoogleAuthUseCase) {
      throw new GoogleAuthFailedException();
    }

    const result = await this.initiateGoogleAuthUseCase.execute({
      redirectPath,
    });

    this.setOAuthStateCookie(
      response,
      result.stateCookieValue,
      result.stateCookieMaxAgeSeconds,
    );

    response.redirect(HttpStatus.FOUND, result.authorizationUrl);
  }

  @Get("google/callback")
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async handleGoogleCallback(
    @Req() request: RequestWithMeta & RequestWithCookies,
    @Res() response: Response,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") oauthError?: string,
  ): Promise<void> {
    const stateCookieValue = this.extractCookieValue(
      request,
      OAUTH_STATE_COOKIE_NAME,
    );
    this.clearOAuthStateCookie(response);

    const frontendOrigin = this.resolveFrontendOrigin();

    if (!this.handleGoogleCallbackUseCase) {
      const errorUrl = new URL("/login", frontendOrigin);
      errorUrl.searchParams.set("oauthError", "GOOGLE_AUTH_FAILED");
      response.redirect(HttpStatus.FOUND, errorUrl.toString());
      return;
    }

    try {
      const result = await this.handleGoogleCallbackUseCase.execute({
        code,
        state,
        oauthError,
        stateCookieValue,
      });

      this.setAuthCookies(
        response,
        result.loginResult.refreshToken,
        result.loginResult.csrfToken,
        result.loginResult.refreshExpiresInSeconds,
      );

      const callbackUrl = new URL("/auth/google/callback", frontendOrigin);
      if (result.redirectPath) {
        callbackUrl.searchParams.set("redirect", result.redirectPath);
      }

      response.redirect(HttpStatus.FOUND, callbackUrl.toString());
    } catch (error) {
      if (this.shouldClearCookiesOnError(error)) {
        this.clearAuthCookies(response);
      }

      const safeCode =
        error instanceof DomainException ? error.code : "GOOGLE_AUTH_FAILED";
      const errorUrl = new URL("/login", frontendOrigin);
      errorUrl.searchParams.set("oauthError", safeCode);
      response.redirect(HttpStatus.FOUND, errorUrl.toString());
    }
  }

  private setAuthCookies(
    response: Response,
    refreshToken: string,
    csrfToken: string,
    refreshExpiresInSeconds: number,
  ): void {
    const baseOptions = this.buildBaseCookieOptions();
    const maxAgeMs = refreshExpiresInSeconds * 1000;

    response.cookie("refreshToken", refreshToken, {
      ...baseOptions,
      httpOnly: true,
      path: "/api/v1/auth",
      maxAge: maxAgeMs,
    });

    response.cookie("XSRF-TOKEN", csrfToken, {
      ...baseOptions,
      httpOnly: false,
      path: "/",
      maxAge: maxAgeMs,
    });
  }

  private clearAuthCookies(response: Response): void {
    const baseOptions = this.buildBaseCookieOptions();

    response.clearCookie("refreshToken", {
      ...baseOptions,
      httpOnly: true,
      path: "/api/v1/auth",
    });

    response.clearCookie("XSRF-TOKEN", {
      ...baseOptions,
      httpOnly: false,
      path: "/",
    });
  }

  private buildBaseCookieOptions(): {
    secure: boolean;
    sameSite: "lax";
    domain?: string;
  } {
    const domain = this.getCookieDomain();
    return {
      secure: this.isSecureCookieEnabled(),
      sameSite: "lax",
      ...(domain ? { domain } : {}),
    };
  }

  private setOAuthStateCookie(
    response: Response,
    value: string,
    maxAgeSeconds: number,
  ): void {
    const baseOptions = this.buildBaseCookieOptions();

    response.cookie(OAUTH_STATE_COOKIE_NAME, value, {
      ...baseOptions,
      httpOnly: true,
      path: "/api/v1/auth/google",
      maxAge: maxAgeSeconds * 1000,
    });
  }

  private clearOAuthStateCookie(response: Response): void {
    const baseOptions = this.buildBaseCookieOptions();

    response.clearCookie(OAUTH_STATE_COOKIE_NAME, {
      ...baseOptions,
      httpOnly: true,
      path: "/api/v1/auth/google",
    });
  }

  private extractRefreshTokenCookie(
    request: RequestWithCookies,
  ): string | undefined {
    return this.extractCookieValue(request, "refreshToken");
  }

  private extractCookieValue(
    request: RequestWithCookies,
    cookieName: string,
  ): string | undefined {
    const rawCookie = request.cookies?.[cookieName];
    return typeof rawCookie === "string" ? rawCookie : undefined;
  }

  private resolveFrontendOrigin(): string {
    const configured = this.configService?.get<string>("FRONTEND_ORIGIN");
    const allowedOrigins = parseAllowedOrigins(configured);
    const firstOrigin = allowedOrigins.values().next().value;

    if (firstOrigin) {
      return firstOrigin;
    }

    if (this.configService?.get<string>("NODE_ENV") === "test") {
      return "http://localhost:5173";
    }

    throw new GoogleAuthFailedException(
      "Frontend origin is not configured for OAuth redirects.",
    );
  }

  private shouldClearCookiesOnError(error: unknown): boolean {
    return (
      error instanceof RefreshTokenInvalidException ||
      error instanceof RefreshTokenReuseDetectedException ||
      error instanceof AccountSuspendedException ||
      error instanceof AccountInactiveException
    );
  }

  private isSecureCookieEnabled(): boolean {
    const explicit = this.configService?.get<string>("COOKIE_SECURE")?.trim();
    if (explicit === "true") {
      return true;
    }
    if (explicit === "false") {
      return false;
    }
    return this.configService?.get<string>("NODE_ENV") === "production";
  }

  private getCookieDomain(): string | undefined {
    const domain = this.configService?.get<string>("COOKIE_DOMAIN")?.trim();
    return domain && domain.length > 0 ? domain : undefined;
  }

  private buildEnvelope<T>(
    data: T,
    request: { requestId?: string },
  ): ApiSuccessEnvelope<T> {
    return {
      success: true,
      data,
      meta: {
        requestId: request.requestId ?? randomUUID(),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
