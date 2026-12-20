import "express";
declare global {
  namespace Express {
    interface Request {
      auth?: { subjectId: string; subjectType: "ADMIN" | "OWNER"; role: string; mustChangePassword?: boolean; clerkUserId?: string };
    }
  }
}
export {};
