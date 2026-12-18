import type { Collection, Db, IndexDescription } from "mongodb";

import { getDb } from "../config/db.js";
import { COLLECTIONS } from "../constants/collections.js";
import type { Category } from "../types/category.types.js";
import { createCollectionIndexes } from "./collection.utils.js";

export const categoryIndexes: readonly IndexDescription[] = [
  { key: { categoryName: 1 }, name: "categories_category_name_idx" },
];

export function getCategoriesCollection(): Collection<Category> {
  return getDb().collection<Category>(COLLECTIONS.CATEGORIES);
}

export async function ensureCategoryIndexes(db: Db = getDb()): Promise<void> {
  await createCollectionIndexes(db, COLLECTIONS.CATEGORIES, categoryIndexes);
}
