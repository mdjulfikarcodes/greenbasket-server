import { MongoServerError, type Db, type IndexDescription } from "mongodb";

const NAMESPACE_EXISTS_ERROR_CODE = 48;

/**
 * Creates a collection if it does not already exist. Safe to call repeatedly.
 */
export async function ensureCollection(db: Db, name: string): Promise<void> {
  const existing = await db
    .listCollections({ name }, { nameOnly: true })
    .toArray();

  if (existing.length > 0) {
    return;
  }

  try {
    await db.createCollection(name);
  } catch (error) {
    if (
      error instanceof MongoServerError &&
      error.code === NAMESPACE_EXISTS_ERROR_CODE
    ) {
      return;
    }

    throw error;
  }
}

/**
 * Ensures the collection exists and creates its indexes.
 * MongoDB treats repeated createIndexes calls with the same definitions as no-ops.
 */
export async function createCollectionIndexes(
  db: Db,
  name: string,
  indexes: readonly IndexDescription[],
): Promise<void> {
  await ensureCollection(db, name);

  if (indexes.length === 0) {
    return;
  }

  await db.collection(name).createIndexes([...indexes]);
}
