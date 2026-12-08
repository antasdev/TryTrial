import { Test, TestingModule } from "@nestjs/testing";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";

describe("AppController", () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe("root & health endpoints", () => {
    it("should return service status from root endpoint", () => {
      expect(appController.getStatus()).toEqual({
        status: "ok",
        service: "trytrial-backend",
      });
    });

    it("should return service status from health endpoint", () => {
      expect(appController.getHealth()).toEqual({
        status: "ok",
        service: "trytrial-backend",
      });
    });
  });
});
