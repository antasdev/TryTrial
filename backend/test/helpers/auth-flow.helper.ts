import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import request from "supertest";
import type { App } from "supertest/types";
import { UserRole } from "../../src/domain/enums/user-role.enum";
import {
  DEFAULT_TEST_PASSWORD,
  DEFAULT_TEST_USER_ID,
} from "../factories/user.factory";
import type { FakeEmailSender } from "../fakes/fake-email.sender";
import { extractCookieValue, extractSetCookies } from "./cookie.helper";
import { E2E_TEST_CONFIG } from "./create-e2e-app";

const jwtSigner = new JwtService();

export interface RegisteredSampleUser {
  userId: string;
  email: string;
  verificationToken: string;
  otp: string;
}

export interface LoggedInSampleSession {
  userId: string;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  cookies: string[];
}

export async function registerSampleUser(
  app: INestApplication<App>,
  emailSender: FakeEmailSender,
  options: {
    email?: string;
    userName?: string;
    displayName?: string;
    password?: string;
  } = {},
): Promise<RegisteredSampleUser> {
  const email = options.email ?? "player@example.com";
  const res = await request(app.getHttpServer())
    .post("/api/v1/auth/register")
    .send({
      email,
      password: options.password ?? DEFAULT_TEST_PASSWORD,
      userName: options.userName ?? "rahul_kerala",
      displayName: options.displayName ?? "Rahul Menon",
    })
    .expect(201);

  const body = res.body as {
    data: { userId: string; email: string; verificationToken: string };
  };

  return {
    userId: body.data.userId,
    email: body.data.email,
    verificationToken: body.data.verificationToken,
    otp: emailSender.getLatestOtp(body.data.email) ?? "",
  };
}

export async function verifySampleEmail(
  app: INestApplication<App>,
  email: string,
  otp: string,
): Promise<void> {
  await request(app.getHttpServer())
    .post("/api/v1/auth/verify-email")
    .send({ email, otp })
    .expect(200);
}

export async function loginSampleUser(
  app: INestApplication<App>,
  email = "player@example.com",
  password = DEFAULT_TEST_PASSWORD,
): Promise<LoggedInSampleSession> {
  const res = await request(app.getHttpServer())
    .post("/api/v1/auth/login")
    .send({ email, password })
    .expect(200);

  const body = res.body as {
    data: { accessToken: string; user: { id: string } };
  };
  const cookies = extractSetCookies(res.headers);

  return {
    userId: body.data.user.id,
    accessToken: body.data.accessToken,
    refreshToken: extractCookieValue(cookies, "refreshToken"),
    csrfToken: extractCookieValue(cookies, "XSRF-TOKEN"),
    cookies,
  };
}

export async function registerVerifyAndLogin(
  app: INestApplication<App>,
  emailSender: FakeEmailSender,
  options: {
    email?: string;
    userName?: string;
    displayName?: string;
    password?: string;
  } = {},
): Promise<LoggedInSampleSession & { email: string }> {
  const registered = await registerSampleUser(app, emailSender, options);
  await verifySampleEmail(app, registered.email, registered.otp);
  const session = await loginSampleUser(
    app,
    registered.email,
    options.password ?? DEFAULT_TEST_PASSWORD,
  );
  return {
    ...session,
    email: registered.email,
  };
}

export function signTestAccessToken(
  overrides: Record<string, unknown> = {},
  secret: string = E2E_TEST_CONFIG.JWT_ACCESS_SECRET,
  expiresIn: number | "15m" = "15m",
): Promise<string> {
  return jwtSigner.signAsync(
    {
      sub: DEFAULT_TEST_USER_ID,
      role: UserRole.USER,
      jti: randomUUID(),
      ...overrides,
    },
    { secret, expiresIn },
  );
}

export function signTestRefreshToken(
  overrides: Record<string, unknown> = {},
  secret: string = E2E_TEST_CONFIG.JWT_REFRESH_SECRET,
  expiresIn: number | "7d" = "7d",
): Promise<string> {
  return jwtSigner.signAsync(
    {
      sub: DEFAULT_TEST_USER_ID,
      fid: randomUUID(),
      jti: randomUUID(),
      type: "refresh",
      ...overrides,
    },
    { secret, expiresIn },
  );
}
