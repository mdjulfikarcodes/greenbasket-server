import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Transaction } from "../types/transaction.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const transactionIndexes: readonly IndexDescription[] = [
  {
    key: { transactionId: 1 },
    name: "transactions_transaction_id_unique_idx",
    unique: true,
  },
  { key: { orderId: 1 }, name: "transactions_order_id_idx" },
  {
    key: { orderId: 1 },
    name: "transactions_order_pending_unique_idx",
    unique: true,
    partialFilterExpression: { paymentStatus: "PENDING" },
  },
  {
    key: { customerId: 1, transactionTime: -1 },
    name: "transactions_customer_time_idx",
  },
];

export function getTransactionsCollection(): Collection<Transaction> {
  return getDb().collection<Transaction>(COLLECTIONS.TRANSACTIONS);
}

export async function ensureTransactionIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(
    db,
    COLLECTIONS.TRANSACTIONS,
    transactionIndexes,
  );
}
