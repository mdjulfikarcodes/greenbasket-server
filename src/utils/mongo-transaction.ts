import { MongoServerError, type ClientSession } from "mongodb";

import { getMongoClient } from "../config/db.js";

function isTransactionUnsupportedError(error: unknown): boolean {
  if (error instanceof MongoServerError && error.code === 20) {
    return true;
  }

  if (error instanceof Error) {
    return /transaction numbers are only allowed on a replica set member or mongos|transactions are not supported/i.test(
      error.message,
    );
  }

  return false;
}

/**
 * Runs an operation inside a MongoDB transaction when the connected deployment
 * supports transactions (replica set or mongos). On standalone deployments that
 * do not support transactions, the operation is executed once without a
 * session so callers can apply their own safe fallback behavior.
 */
export async function runWithTransaction<T>(
  operation: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  const session = getMongoClient().startSession();

  try {
    let result: T | undefined;
    let completed = false;

    try {
      await session.withTransaction(async () => {
        result = await operation(session);
        completed = true;
      });
    } catch (error) {
      if (isTransactionUnsupportedError(error)) {
        return operation(undefined);
      }

      throw error;
    }

    if (!completed) {
      throw new Error("Transaction completed without producing a result.");
    }

    return result as T;
  } finally {
    await session.endSession();
  }
}
