import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Cart } from "../types/cart.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const cartIndexes: readonly IndexDescription[] = [
  {
    key: { customerId: 1 },
    name: "carts_customer_id_unique_idx",
    unique: true,
  },
  { key: { "items.productId": 1 }, name: "carts_items_product_id_idx" },
];

export function getCartsCollection(): Collection<Cart> {
  return getDb().collection<Cart>(COLLECTIONS.CARTS);
}

export async function ensureCartIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(db, COLLECTIONS.CARTS, cartIndexes);
}
