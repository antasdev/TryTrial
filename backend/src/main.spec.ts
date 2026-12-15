import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { AppModule } from "./app.module";
import { PrismaService } from "./infrastructure/database/prisma/prisma.service";
import { NodemailerEmailSender } from "./infrastructure/email/nodemailer-email.sender";
import { RedisClientService } from "./infrastructure/messaging/redis-client.service";

jest.mock("@nestjs/core", () => {
  const actual =
    jest.requireActual<typeof import("@nestjs/core")>("@nestjs/core");
  return {
    ...actual,
    NestFactory: {
      create: jest.fn(),
    },
  };
});

describe("Application bootstrap and graceful shutdown", () => {
  it("enables NestJS shutdown hooks during bootstrap", async () => {
    const mockApp = {
      use: jest.fn(),
      enableCors: jest.fn(),
      setGlobalPrefix: jest.fn(),
      useGlobalInterceptors: jest.fn(),
      useGlobalFilters: jest.fn(),
      enableShutdownHooks: jest.fn(),
      listen: jest.fn().mockResolvedValue(undefined),
    };
    const createMock = jest.mocked(NestFactory.create);
    createMock.mockResolvedValueOnce(
      mockApp as unknown as Awaited<ReturnType<typeof NestFactory.create>>,
    );

    await import("./main.js");
    await new Promise((resolve) => setImmediate(resolve));

    expect(createMock).toHaveBeenCalledWith(AppModule);
    expect(mockApp.enableShutdownHooks).toHaveBeenCalledTimes(1);
    expect(mockApp.listen).toHaveBeenCalled();
  });

  it("triggers Prisma, Redis, and SMTP lifecycle cleanup when shutdown runs", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === "NODE_ENV" ? "test" : undefined),
      })
      .compile();

    const app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    const prismaService = app.get(PrismaService);
    const redisClientService = app.get(RedisClientService);
    const prismaDestroySpy = jest
      .spyOn(prismaService, "onModuleDestroy")
      .mockResolvedValue(undefined);
    const redisDestroySpy = jest.spyOn(redisClientService, "onModuleDestroy");
    const emailDestroySpy = jest.spyOn(
      NodemailerEmailSender.prototype,
      "onModuleDestroy",
    );

    await app.close();

    expect(prismaDestroySpy).toHaveBeenCalledTimes(1);
    expect(redisDestroySpy).toHaveBeenCalledTimes(1);
    expect(emailDestroySpy).toHaveBeenCalledTimes(1);
  });
});
