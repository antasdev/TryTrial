import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { Observable } from "rxjs";

export interface RequestWithMeta extends Request {
  requestId?: string;
}

@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithMeta>();
    const response = http.getResponse<Response>();

    const headerValue = request.header("x-request-id");
    const requestId =
      typeof headerValue === "string" && headerValue.trim().length > 0
        ? headerValue.trim()
        : randomUUID();

    request.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);

    return next.handle();
  }
}
