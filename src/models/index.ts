import type { Db } from "mongodb";

import { getDb } from "../config/db.js";
import { ensureCartIndexes } from "./cart.model.js";
import { ensureCategoryIndexes } from "./category.model.js";
import { ensureOrderIndexes } from "./order.model.js";
import { ensureProductIndexes } from "./product.model.js";
import { ensureStoreIndexes } from "./store.model.js";
import { ensureTransactionIndexes } from "./transaction.model.js";

export {
  cartIndexes,
  ensureCartIndexes,
  getCartsCollection,
} from "./cart.model.js";
export {
  categoryIndexes,
  ensureCategoryIndexes,
  getCategoriesCollection,
} from "./category.model.js";
export {
  ensureOrderIndexes,
  getOrdersCollection,
  orderIndexes,
} from "./order.model.js";
export {
  ensureProductIndexes,
  getProductsCollection,
  productIndexes,
} from "./product.model.js";
export {
  ensureStoreIndexes,
  getStoresCollection,
  storeIndexes,
} from "./store.model.js";
export {
  ensureTransactionIndexes,
  getTransactionsCollection,
  transactionIndexes,
} from "./transaction.model.js";

/**
 * Creates the GreenBasket domain collections and indexes.
 * Safe to call repeatedly; Better Auth collections are not touched.
 */
export async function initializeDatabaseCollections(
  db: Db = getDb(),
): Promise<void> {
  await Promise.all([
    ensureStoreIndexes(db),
    ensureCategoryIndexes(db),
    ensureProductIndexes(db),
    ensureCartIndexes(db),
    ensureOrderIndexes(db),
    ensureTransactionIndexes(db),
  ]);
}
