import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Order } from "../types/order.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const orderIndexes: readonly IndexDescription[] = [
  {
    key: { orderNumber: 1 },
    name: "orders_order_number_unique_idx",
    unique: true,
  },
  {
    key: { customerId: 1, createdAt: -1 },
    name: "orders_customer_created_at_idx",
  },
  {
    key: { storeId: 1, orderStatus: 1, createdAt: -1 },
    name: "orders_store_status_created_at_idx",
  },
  { key: { orderStatus: 1 }, name: "orders_status_idx" },
  {
    key: { storeManagerId: 1, createdAt: -1 },
    name: "orders_store_manager_created_at_idx",
  },
];

export function getOrdersCollection(): Collection<Order> {
  return getDb().collection<Order>(COLLECTIONS.ORDERS);
}

export async function ensureOrderIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(db, COLLECTIONS.ORDERS, orderIndexes);
}
