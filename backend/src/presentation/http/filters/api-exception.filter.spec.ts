import { ArgumentsHost } from "@nestjs/common";
import type { IAppLogger } from "../../../application/interfaces/app-logger.interface";
import { VerificationSetupUnavailableException } from "../../../domain/exceptions/domain.exception";
import { ApiExceptionFilter } from "./api-exception.filter";

describe("ApiExceptionFilter", () => {
  const createHost = (requestId?: string) => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const setHeader = jest.fn();

    const request = {
      requestId,
      header: jest.fn(() => undefined),
    };
    const response = {
      setHeader,
      status,
    };

    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    return { host, setHeader, status, json };
  };

  it("logs sanitized 500 server error metadata without leaking exception messages", () => {
    const logger: jest.Mocked<IAppLogger> = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    const filter = new ApiExceptionFilter(logger);
    const { host, status, json } = createHost("req-500-test");

    filter.catch(new Error("postgresql://user:secret@host/db failed"), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
        },
      }),
    );
    expect(logger.error).toHaveBeenCalledWith(
      "Request failed with server error",
      {
        requestId: "req-500-test",
        statusCode: 500,
        errorName: "Error",
      },
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("secret");
  });

  it("formats 503 VerificationSetupUnavailableException without internal userId", () => {
    const logger: jest.Mocked<IAppLogger> = {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    const filter = new ApiExceptionFilter(logger);
    const { host, status, json } = createHost("req-503-test");

    filter.catch(new VerificationSetupUnavailableException(), host);

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: "SERVICE_UNAVAILABLE",
          details: {
            status: "PENDING_VERIFICATION",
            otpSent: false,
            recoveryEndpoint: "/api/v1/auth/resend-otp",
          },
        }) as Record<string, unknown>,
      }),
    );
  });
});
