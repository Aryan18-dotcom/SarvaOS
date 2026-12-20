import crypto from "node:crypto";

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function pem(value: string | undefined): string {
  if (!value) throw new Error("Required signing key environment variable is missing");
  return value.replace(/\\n/g, "\n");
}
