/**
 * MongoDB migration entry point.
 * Mongoose schema indexes are created from models in development.
 * For production data changes, add timestamped, idempotent scripts here
 * and record each applied migration in a `schema_migrations` collection.
 */
import mongoose from "mongoose";
import { env } from "../config/env";
async function main() {
  await mongoose.connect(env.MONGODB_URI);
  const collection = mongoose.connection.collection("schema_migrations");
  await collection.createIndex({ name: 1 }, { unique: true });
  console.log("MongoDB migration ledger is ready. No pending migrations.");
  await mongoose.disconnect();
}
main().catch(async error => { console.error(error); await mongoose.disconnect(); process.exit(1); });
