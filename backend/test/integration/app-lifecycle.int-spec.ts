import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { AppModule } from "../../src/app.module";
import { PrismaService } from "../../src/infrastructure/database/prisma/prisma.service";
import { NodemailerEmailSender } from "../../src/infrastructure/email/nodemailer-email.sender";
import { RedisClientService } from "../../src/infrastructure/messaging/redis-client.service";

describe("AppModule lifecycle integration", () => {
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
