import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { Response } from "express";
import { ZodValidationException } from "nestjs-zod";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import type { IAppLogger } from "../../../application/interfaces/app-logger.interface";
import { DomainException } from "../../../domain/exceptions/domain.exception";
import type { RequestWithMeta } from "../interceptors/request-id.interceptor";

interface ApiErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger?: IAppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithMeta>();
    const response = ctx.getResponse<Response>();

    const headerRequestId = request.header("x-request-id");
    const requestId =
      request.requestId ??
      (typeof headerRequestId === "string" && headerRequestId.trim().length > 0
        ? headerRequestId.trim()
        : randomUUID());

    response.setHeader("X-Request-Id", requestId);

    const payload = this.buildPayload(exception, requestId);
    const status = this.resolveStatus(exception);

    if (status >= 500) {
      this.logger?.error("Request failed with server error", {
        requestId,
        statusCode: status,
        errorName: exception instanceof Error ? exception.name : "UnknownError",
      });
    }

    response.status(status).json(payload);
  }

  private resolveStatus(exception: unknown): number {
    if (exception instanceof DomainException) {
      return exception.statusCode;
    }
    if (exception instanceof HttpException) {
      return exception.getStatus();
    }
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }

  private buildPayload(exception: unknown, requestId: string): ApiErrorPayload {
    const meta = {
      requestId,
      timestamp: new Date().toISOString(),
    };

    if (exception instanceof DomainException) {
      return {
        success: false,
        error: {
          code: exception.code,
          message: exception.message,
          ...(exception.details !== undefined
            ? { details: exception.details }
            : {}),
        },
        meta,
      };
    }

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError();
      const details =
        zodError instanceof ZodError
          ? zodError.issues.map((issue) => ({
              field: issue.path.join(".") || "body",
              message: issue.message,
            }))
          : [];

      return {
        success: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          details,
        },
        meta,
      };
    }

    if (exception instanceof ThrottlerException) {
      return {
        success: false,
        error: {
          code: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Please try again later.",
        },
        meta,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code =
        status === Number(HttpStatus.BAD_REQUEST)
          ? "INVALID_REQUEST"
          : status === Number(HttpStatus.UNAUTHORIZED)
            ? "UNAUTHORIZED"
            : status === Number(HttpStatus.FORBIDDEN)
              ? "FORBIDDEN"
              : status === Number(HttpStatus.NOT_FOUND)
                ? "RESOURCE_NOT_FOUND"
                : "HTTP_ERROR";

      return {
        success: false,
        error: {
          code,
          message: exception.message,
        },
        meta,
      };
    }

    return {
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
      meta,
    };
  }
}
