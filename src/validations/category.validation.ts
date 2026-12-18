import type { Category } from "../types/category.types.js";
import { HttpError } from "../utils/http-error.js";

type CategoryField = "categoryName" | "description" | "imageUrl";

export type CreateCategoryInput = Pick<Category, CategoryField>;
export type UpdateCategoryInput = Partial<CreateCategoryInput>;

const CATEGORY_FIELDS: readonly CategoryField[] = [
  "categoryName",
  "description",
  "imageUrl",
];

const FIELD_LABELS: Record<CategoryField, string> = {
  categoryName: "Category name",
  description: "Description",
  imageUrl: "Image URL",
};

const FIELD_MAX_LENGTHS: Record<CategoryField, number> = {
  categoryName: 100,
  description: 2000,
  imageUrl: 2048,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateCategoryField(field: CategoryField, value: unknown): string {
  const label = FIELD_LABELS[field];

  if (value === undefined || value === null) {
    throw new HttpError(400, `${label} is required.`);
  }

  if (typeof value !== "string") {
    throw new HttpError(400, `${label} must be a string.`);
  }

  const trimmedValue = value.trim();

  if (trimmedValue.length === 0) {
    throw new HttpError(400, `${label} cannot be empty.`);
  }

  if (trimmedValue.length > FIELD_MAX_LENGTHS[field]) {
    throw new HttpError(
      400,
      `${label} must be at most ${FIELD_MAX_LENGTHS[field]} characters.`,
    );
  }

  return trimmedValue;
}

export function parseCreateCategoryInput(body: unknown): CreateCategoryInput {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  return {
    categoryName: validateCategoryField("categoryName", body.categoryName),
    description: validateCategoryField("description", body.description),
    imageUrl: validateCategoryField("imageUrl", body.imageUrl),
  };
}

export function parseUpdateCategoryInput(body: unknown): UpdateCategoryInput {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const input: UpdateCategoryInput = {};
  let hasField = false;

  for (const field of CATEGORY_FIELDS) {
    const value = body[field];

    if (value === undefined) {
      continue;
    }

    input[field] = validateCategoryField(field, value);
    hasField = true;
  }

  if (!hasField) {
    throw new HttpError(
      400,
      "At least one of categoryName, description, or imageUrl is required.",
    );
  }

  return input;
}
