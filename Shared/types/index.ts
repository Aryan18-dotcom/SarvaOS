export type AccountStatus = "ACTIVE" | "FROZEN";
export type ApplicationStatus = "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
export type SubscriptionStatus = "TRIAL" | "ACTIVE" | "PAST_DUE" | "STOPPED" | "EXPIRED";
export interface ApiResponse<T> { success: boolean; data: T | null; message: string; error: { code: string } | null; requestId?: string; }
export interface Address { line1: string; city: string; state: string; postalCode: string; country: string; }
