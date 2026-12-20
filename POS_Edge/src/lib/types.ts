export type SessionPayload = {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: string;
  offlineLease: { payload: string; signature: string; algorithm: "Ed25519" };
  user: {
    id: string;
    name?: string;
    loginId?: string;
    role: string;
    mustChangePassword?: boolean;
  };
  restaurant: { id: string; name: string };
  branch: { id: string; name: string; code: string };
  subscription: {
    planCode: string;
    status: string;
    effectiveFeatures: string[];
    maxBranches: number;
    leaseDays: number;
    graceHours: number;
  };
};

export type OfflineLeaseClaims = {
  sub: string;
  restaurantId: string;
  branchId: string;
  deviceId: string;
  role: string;
  planCode: string;
  effectiveFeatures: string[];
  maxBranches: number;
  issuedAt: string;
  leaseExpiresAt: string;
  graceExpiresAt: string;
  sessionExpiresAt: string;
};

export type AppSession = Omit<SessionPayload, "refreshToken"> & {
  offlineMode: boolean;
  leaseState: "VALID" | "GRACE" | "EXPIRED";
};