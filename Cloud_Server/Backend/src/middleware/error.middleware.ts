import { Request, Response, NextFunction } from "express";
import { logger } from "../config/logger";
import { fail } from "../utils/apiResponse";
export function notFound(req: Request, res: Response) {
  return fail(res, 404, "NOT_FOUND", `Route ${req.method} ${req.path} was not found`);
}
export function errorHandler(err: Error & { status?: number }, req: Request, res: Response, _next: NextFunction) {
  logger.error({ err, requestId: res.locals.requestId }, "Request failed");
  const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
  return fail(res, status, status === 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR", status === 500 ? "An unexpected error occurred" : err.message);
}
