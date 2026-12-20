import { AuditLog } from "../models/AuditLog.model";
export async function audit(input: {
  actorType: "ADMIN" | "OWNER" | "SYSTEM"; actorId?: string; action: string;
  resourceType?: string; resourceId?: string; metadata?: Record<string, unknown>; ipAddress?: string;
}) {
  await AuditLog.create(input);
}
