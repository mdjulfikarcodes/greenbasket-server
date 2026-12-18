import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Store } from "../types/store.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const storeIndexes: readonly IndexDescription[] = [
  { key: { storeManagerId: 1 }, name: "stores_store_manager_id_idx" },
  { key: { isActive: 1 }, name: "stores_is_active_idx" },
];

export function getStoresCollection(): Collection<Store> {
  return getDb().collection<Store>(COLLECTIONS.STORES);
}

export async function ensureStoreIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(db, COLLECTIONS.STORES, storeIndexes);
}
