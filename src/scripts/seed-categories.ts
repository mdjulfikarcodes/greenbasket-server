import { ObjectId } from "mongodb";

import { closeDatabaseConnection, connectToDatabase } from "../config/db.js";
import { getCategoriesCollection } from "../models/category.model.js";
import type { CategoryDocument } from "../types/category.types.js";
import { INITIAL_CATEGORIES } from "./initial-categories.js";

function getSafeErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Unknown error.";
  }

  return error.message.replace(
    /mongodb(?:\+srv)?:\/\/[^\s"']+/gi,
    "mongodb://[redacted]",
  );
}

async function seedInitialCategories(): Promise<void> {
  const db = await connectToDatabase();
  const categories = getCategoriesCollection();
  const insertedNames: string[] = [];
  const skippedNames: string[] = [];
  const now = new Date();

  for (const initialCategory of INITIAL_CATEGORIES) {
    // Match the Category API's case-insensitive name uniqueness rule.
    const existingCategory = await categories.findOne(
      { categoryName: initialCategory.categoryName },
      {
        collation: { locale: "en", strength: 2 },
        projection: { _id: 1 },
      },
    );

    if (existingCategory) {
      skippedNames.push(initialCategory.categoryName);
      continue;
    }

    const category: CategoryDocument = {
      _id: new ObjectId(),
      categoryName: initialCategory.categoryName,
      description: initialCategory.description,
      imageUrl: initialCategory.imageUrl,
      createdAt: now,
      updatedAt: now,
    };

    await categories.insertOne(category);
    insertedNames.push(initialCategory.categoryName);
  }

  const totalCount = await categories.countDocuments();

  console.log(`[seed:categories] Database: ${db.databaseName}`);
  console.log(
    `[seed:categories] Inserted (${insertedNames.length}): ${
      insertedNames.length > 0 ? insertedNames.join(", ") : "none"
    }`,
  );
  console.log(
    `[seed:categories] Skipped existing (${skippedNames.length}): ${
      skippedNames.length > 0 ? skippedNames.join(", ") : "none"
    }`,
  );
  console.log(
    `[seed:categories] Total categories now: ${totalCount}`,
  );
}

try {
  await seedInitialCategories();
} catch (error) {
  console.error(
    `[seed:categories] Failed: ${getSafeErrorMessage(error)}`,
  );
  process.exitCode = 1;
} finally {
  await closeDatabaseConnection();
}
