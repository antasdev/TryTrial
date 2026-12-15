import { INestApplication, RequestMethod } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { PinoAppLogger } from "./infrastructure/logging/pino-app.logger";
import { ApiExceptionFilter } from "./presentation/http/filters/api-exception.filter";
import { RequestIdInterceptor } from "./presentation/http/interceptors/request-id.interceptor";
import { parseAllowedOrigins } from "./presentation/http/security/csrf-origin.validator";

export function configureApp(app: INestApplication): void {
  let configuredFrontendOrigin: string | undefined;
  if (typeof app.get === "function") {
    try {
      const configService = app.get(ConfigService, { strict: false });
      configuredFrontendOrigin = configService?.get<string>("FRONTEND_ORIGIN");
    } catch {
      configuredFrontendOrigin = undefined;
    }
  }

  const allowedOrigins = parseAllowedOrigins(
    configuredFrontendOrigin ?? process.env.FRONTEND_ORIGIN,
  );

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }

      try {
        const normalized = new URL(requestOrigin).origin;
        callback(null, allowedOrigins.has(normalized));
      } catch {
        callback(null, false);
      }
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-CSRF-Token",
      "X-Request-Id",
    ],
  });
  app.setGlobalPrefix("api/v1", {
    exclude: [
      { path: "", method: RequestMethod.GET },
      { path: "health", method: RequestMethod.GET },
    ],
  });
  app.useGlobalInterceptors(new RequestIdInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter(new PinoAppLogger()));
}
