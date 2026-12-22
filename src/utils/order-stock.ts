import { ObjectId, type ClientSession } from "mongodb";

import { getProductsCollection } from "../models/index.js";
import type { OrderDocument } from "../types/order.types.js";
import { HttpError } from "./http-error.js";

export interface StockAdjustment {
  productId: ObjectId;
  quantity: number;
}

export function collectRestorationAdjustments(
  order: OrderDocument,
): StockAdjustment[] {
  const quantitiesByProduct = new Map<string, StockAdjustment>();

  for (const item of order.items) {
    if (
      !(item.productId instanceof ObjectId) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      continue;
    }

    const key = item.productId.toHexString();
    const existing = quantitiesByProduct.get(key);
    const nextQuantity = (existing?.quantity ?? 0) + item.quantity;

    if (!Number.isSafeInteger(nextQuantity)) {
      throw new HttpError(
        409,
        "Order quantities are invalid for stock restoration.",
      );
    }

    quantitiesByProduct.set(key, {
      productId: item.productId,
      quantity: nextQuantity,
    });
  }

  return [...quantitiesByProduct.values()];
}

export async function restoreOrderStock(
  order: OrderDocument,
  now: Date,
  session: ClientSession | undefined,
): Promise<void> {
  const adjustments = collectRestorationAdjustments(order);

  if (adjustments.length === 0) {
    return;
  }

  const sessionOptions = session ? { session } : {};
  const products = getProductsCollection();

  for (const adjustment of adjustments) {
    const update = await products.updateOne(
      { _id: adjustment.productId },
      {
        $inc: { stockQuantity: adjustment.quantity },
        $set: { updatedAt: now },
      },
      sessionOptions,
    );

    if (update.matchedCount !== 1) {
      console.warn(
        `[orders] Skipped stock restoration because product ${adjustment.productId.toHexString()} no longer exists.`,
      );
    }
  }
}
