const crypto = require("node:crypto");

const errors = [];
const apiUrl = process.env.NEXT_PUBLIC_CLOUD_API_URL;
const publicKey = (process.env.NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY || "")
  .replace(/\\n/g, "\n")
  .trim();

if (!apiUrl) {
  errors.push("NEXT_PUBLIC_CLOUD_API_URL is required.");
} else {
  try {
    const parsedUrl = new URL(apiUrl);
    if (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.pathname !== "/api/v1/pos" ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.search ||
      parsedUrl.hash
    ) {
      errors.push(
        "NEXT_PUBLIC_CLOUD_API_URL must be an HTTPS URL ending in /api/v1/pos."
      );
    }
  } catch {
    errors.push("NEXT_PUBLIC_CLOUD_API_URL must be a valid URL.");
  }
}

if (!publicKey) {
  errors.push("NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY is required.");
} else {
  try {
    const parsedKey = crypto.createPublicKey(publicKey);
    if (parsedKey.asymmetricKeyType !== "ed25519") {
      errors.push(
        "NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY must be an Ed25519 public key."
      );
    }
  } catch {
    errors.push(
      "NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY must be a valid PEM public key."
    );
  }
}

if (errors.length > 0) {
  console.error(`Invalid POS production configuration:\n- ${errors.join("\n- ")}`);
  process.exitCode = 1;
}
