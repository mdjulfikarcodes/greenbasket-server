import { closeDatabaseConnection, connectToDatabase } from "../config/db.js";
import { getCategoriesCollection } from "../models/category.model.js";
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

async function updateCategoryImages(): Promise<void> {
  const db = await connectToDatabase();
  const categories = getCategoriesCollection();
  const updatedNames: string[] = [];
  const skippedNames: string[] = [];
  const missingNames: string[] = [];

  for (const initialCategory of INITIAL_CATEGORIES) {
    const existingCategory = await categories.findOne(
      { categoryName: initialCategory.categoryName },
      {
        collation: { locale: "en", strength: 2 },
        projection: { _id: 1, categoryName: 1, imageUrl: 1 },
      },
    );

    if (!existingCategory) {
      missingNames.push(initialCategory.categoryName);
      continue;
    }

    if (existingCategory.imageUrl === initialCategory.imageUrl) {
      skippedNames.push(initialCategory.categoryName);
      continue;
    }

    const result = await categories.updateOne(
      { _id: existingCategory._id },
      { $set: { imageUrl: initialCategory.imageUrl } },
    );

    if (result.matchedCount === 1 && result.modifiedCount === 1) {
      updatedNames.push(initialCategory.categoryName);
    } else {
      skippedNames.push(initialCategory.categoryName);
    }
  }

  console.log(`[update:category-images] Database: ${db.databaseName}`);
  console.log(
    `[update:category-images] Updated (${updatedNames.length}): ${
      updatedNames.length > 0 ? updatedNames.join(", ") : "none"
    }`,
  );
  console.log(
    `[update:category-images] Skipped already up to date (${skippedNames.length}): ${
      skippedNames.length > 0 ? skippedNames.join(", ") : "none"
    }`,
  );
  console.log(
    `[update:category-images] Missing categories (${missingNames.length}): ${
      missingNames.length > 0 ? missingNames.join(", ") : "none"
    }`,
  );

  if (missingNames.length > 0) {
    process.exitCode = 1;
  }
}

try {
  await updateCategoryImages();
} catch (error) {
  console.error(
    `[update:category-images] Failed: ${getSafeErrorMessage(error)}`,
  );
  process.exitCode = 1;
} finally {
  await closeDatabaseConnection();
}
