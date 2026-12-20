import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";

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

describe("Application bootstrap", () => {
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
});
