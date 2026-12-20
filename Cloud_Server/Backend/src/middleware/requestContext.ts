import { randomUUID } from "crypto";
import { Request, Response, NextFunction } from "express";
export function requestContext(req: Request, res: Response, next: NextFunction) {
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}
