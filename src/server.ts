import { app } from "./app.js";
import { closeDatabaseConnection, connectToDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { isGoogleAuthEnabled } from "./lib/auth.js";
import { initializeDatabaseCollections } from "./models/index.js";

async function startServer(): Promise<void> {
  try {
    const db = await connectToDatabase();
    await initializeDatabaseCollections(db);
    console.log(
      `[server] MongoDB connected (database: ${db.databaseName}); domain collections and indexes ready.`,
    );
  } catch (error) {
    console.error("[server] Failed to initialize MongoDB. Server will not start.");
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }

  console.log(
    `[auth] Google OAuth provider is ${isGoogleAuthEnabled ? "enabled" : "disabled"}.`,
  );

  const server = app.listen(env.port, () => {
    console.log(`[server] GreenBasket API listening on ${env.betterAuthUrl}.`);
    console.log(`[server] Allowed frontend origin: ${env.clientUrl}.`);
  });

  server.on("error", (error) => {
    console.error(`[server] HTTP server error: ${error.message}`);
    void closeDatabaseConnection().finally(() => process.exit(1));
  });

  let isShuttingDown = false;

  const shutdown = (signal: string): void => {
    if (isShuttingDown) {
      return;
    }

    isShuttingDown = true;
    console.log(`[server] ${signal} received. Shutting down...`);

    server.close((error) => {
      void closeDatabaseConnection()
        .catch((closeError: unknown) => {
          console.error(
            "[server] Failed to close MongoDB connection:",
            closeError instanceof Error ? closeError.message : closeError,
          );
        })
        .finally(() => {
          if (error) {
            console.error(`[server] Error while closing HTTP server: ${error.message}`);
            process.exit(1);
          }

          process.exit(0);
        });
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void startServer();
