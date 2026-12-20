import { INestApplication } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import request from "supertest";
import { App } from "supertest/types";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/app.setup";

describe("AppController (e2e)", () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it("GET / returns service status", async () => {
    await request(app.getHttpServer()).get("/").expect(200).expect({
      status: "ok",
      service: "trytrial-backend",
    });
  });

  it("GET /health returns service status", async () => {
    await request(app.getHttpServer()).get("/health").expect(200).expect({
      status: "ok",
      service: "trytrial-backend",
    });
  });
});
