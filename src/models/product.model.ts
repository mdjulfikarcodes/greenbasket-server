import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Product } from "../types/product.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const productIndexes: readonly IndexDescription[] = [
  { key: { storeId: 1, categoryId: 1 }, name: "products_store_category_idx" },
  { key: { categoryId: 1 }, name: "products_category_id_idx" },
  { key: { storeManagerId: 1 }, name: "products_store_manager_id_idx" },
  { key: { productName: 1 }, name: "products_product_name_idx" },
  {
    key: { productName: "text", description: "text" },
    name: "products_search_text_idx",
    weights: { productName: 10, description: 1 },
  },
];

export function getProductsCollection(): Collection<Product> {
  return getDb().collection<Product>(COLLECTIONS.PRODUCTS);
}

export async function ensureProductIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(db, COLLECTIONS.PRODUCTS, productIndexes);
}
