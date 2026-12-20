import type { Request } from "express";

export interface PosAccessClaims {
  sub: string;
  role: string;
  restaurantId: string;
  branchId: string;
  deviceId: string;
  tokenUse: "access";
}

export interface PosAuthedRequest extends Request {
  posUser?: PosAccessClaims;
}

export interface SyncEventInput {
  eventId: string;
  type: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}
