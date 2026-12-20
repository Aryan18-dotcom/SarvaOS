export {};

export type UpdateStatus =
  | { status: "idle" | "checking" | "up-to-date"; version?: string }
  | { status: "available"; version: string; releaseNotes?: string; forceUpdate?: boolean }
  | { status: "downloading"; percent: number; forceUpdate?: boolean }
  | { status: "downloaded"; version: string; releaseNotes?: string; forceUpdate?: boolean }
  | { status: "dev"; version?: string; message?: string }
  | { status: "error"; message: string };

declare global {
  interface Window {
    sarvaDesktop?: {
      setRefreshToken(token: string): Promise<boolean>;
      getRefreshToken(): Promise<string | null>;
      clearRefreshToken(): Promise<boolean>;
      getDeviceId(): Promise<string>;
      verifyLease(data: {
        payload: string;
        signature: string;
        publicKeyPem: string;
      }): Promise<boolean>;
      getAppVersion(): Promise<string>;
      checkForUpdates(): Promise<UpdateStatus>;
      installUpdate(): Promise<boolean>;
      onUpdateStatus(cb: (data: UpdateStatus) => void): () => void;
    };
  }
}
