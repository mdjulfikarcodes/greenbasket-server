import { MongoClient, type Db } from "mongodb";

import { env } from "./env.js";

let mongoClient: MongoClient | null = null;
let database: Db | null = null;
let connectionPromise: Promise<Db> | null = null;

function createMongoClient(): MongoClient {
  if (!mongoClient) {
    mongoClient = new MongoClient(env.mongodbUri, {
      appName: "greenbasket-server",
      connectTimeoutMS: 10_000,
      serverSelectionTimeoutMS: 10_000,
    });
  }

  return mongoClient;
}

function getSafeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Unknown MongoDB connection error.";
  }

  return error.message.replace(/mongodb(?:\+srv)?:\/\/[^\s"']+/gi, "mongodb://[redacted]");
}

function resolveDatabaseName(uri: string): string {
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri);

  if (!match?.[1]) {
    return "greenbasket";
  }

  try {
    const name = decodeURIComponent(match[1]).trim();
    return name || "greenbasket";
  } catch {
    return "greenbasket";
  }
}

/**
 * Returns the single MongoClient instance used by the server.
 * The client connects lazily once connectToDatabase() is awaited.
 */
export function getMongoClient(): MongoClient {
  return createMongoClient();
}

/**
 * Returns the database configured in MONGODB_URI, or "greenbasket" when the
 * connection string does not include a database name.
 */
export function getDb(): Db {
  if (!database) {
    database = createMongoClient().db(resolveDatabaseName(env.mongodbUri));
  }

  return database;
}

/**
 * Connects to MongoDB once and reuses the same connection for later calls.
 */
export function connectToDatabase(): Promise<Db> {
  if (!connectionPromise) {
    connectionPromise = createMongoClient()
      .connect()
      .then(() => getDb())
      .catch((error: unknown) => {
        mongoClient = null;
        database = null;
        connectionPromise = null;

        throw new Error(
          `Failed to connect to MongoDB: ${getSafeErrorMessage(error)}`,
          { cause: error },
        );
      });
  }

  return connectionPromise;
}

export async function closeDatabaseConnection(): Promise<void> {
  if (!mongoClient) {
    return;
  }

  const client = mongoClient;
  mongoClient = null;
  database = null;
  connectionPromise = null;

  await client.close();
}
