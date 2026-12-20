import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "./logger";
import { bootstrapAdmin } from "../services/bootstrap.service";

export async function connectDatabase() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(env.MONGODB_URI, { autoIndex: env.NODE_ENV !== "production" });
  logger.info("MongoDB connected");
  await bootstrapAdmin();
}
