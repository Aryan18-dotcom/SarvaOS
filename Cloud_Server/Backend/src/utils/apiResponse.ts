import { Response } from "express";
export function ok<T>(res: Response, data: T, message = "Success", status = 200) {
  return res.status(status).json({ success: true, data, message, error: null, requestId: res.locals.requestId });
}
export function fail(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ success: false, data: null, message, error: { code }, requestId: res.locals.requestId });
}
