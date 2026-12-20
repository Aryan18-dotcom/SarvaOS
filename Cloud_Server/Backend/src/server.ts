import { app } from "./app";
import { env } from "./config/env";
import { connectDatabase } from "./config/database";
import { logger } from "./config/logger";

async function start() {
  await connectDatabase();
  const server = app.listen(env.PORT, () => logger.info(`SarvaOS API listening on port ${env.PORT}`));
  const shutdown = (signal: string) => {
    logger.info({ signal }, "Graceful shutdown started");
    server.close(() => {
      import("mongoose").then(({ default: mongoose }) => mongoose.disconnect()).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
start().catch(err => { logger.fatal({ err }, "Server startup failed"); process.exit(1); });
