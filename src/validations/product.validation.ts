import { ObjectId } from "mongodb";

import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const PRODUCT_BODY_FIELDS = new Set([
  "productName",
  "description",
  "imageUrl",
  "categoryId",
  "storeId",
  "regularPrice",
  "discountedPrice",
  "unit",
  "stockQuantity",
]);

const PRODUCT_QUERY_FIELDS = new Set([
  "search",
  "categoryId",
  "storeId",
  "minPrice",
  "maxPrice",
  "availability",
  "sort",
  "page",
  "limit",
]);

export interface CreateProductInput {
  productName: string;
  description: string;
  imageUrl: string;
  categoryId: ObjectId;
  storeId?: ObjectId;
  regularPrice: number;
  discountedPrice?: number;
  unit: string;
  stockQuantity: number;
}

export type UpdateProductInput = Partial<CreateProductInput>;

export type ProductAvailability = "in_stock" | "out_of_stock";

export type ProductSort = "newest" | "price_asc" | "price_desc";

export interface ProductListQuery {
  search?: string;
  categoryId?: ObjectId;
  storeId?: ObjectId;
  minPrice?: number;
  maxPrice?: number;
  availability?: ProductAvailability;
  sort: ProductSort;
  page: number;
  limit: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseObjectIdValue(value: unknown, message: string): ObjectId {
  if (
    typeof value !== "string" ||
    !OBJECT_ID_PATTERN.test(value) ||
    !ObjectId.isValid(value)
  ) {
    throw new HttpError(400, message);
  }

  return new ObjectId(value);
}

export function parseProductId(rawId: unknown): ObjectId {
  return parseObjectIdValue(
    rawId,
    "Invalid product ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseRequiredString(
  value: unknown,
  label: string,
  maxLength: number,
): string {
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

  if (trimmedValue.length > maxLength) {
    throw new HttpError(
      400,
      `${label} must be at most ${maxLength} characters.`,
    );
  }

  return trimmedValue;
}

function parseImageUrl(value: unknown): string {
  const imageUrl = parseRequiredString(value, "imageUrl", 2048);
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(imageUrl);
  } catch {
    throw new HttpError(
      400,
      "imageUrl must be a valid HTTP or HTTPS URL.",
    );
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new HttpError(
      400,
      "imageUrl must be a valid HTTP or HTTPS URL.",
    );
  }

  return imageUrl;
}

function parsePositiveNumber(value: unknown, fieldName: string): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0
  ) {
    throw new HttpError(400, `${fieldName} must be a positive number.`);
  }

  return value;
}

function parseStockQuantity(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    throw new HttpError(
      400,
      "stockQuantity must be a non-negative integer.",
    );
  }

  return value;
}

function parseCategoryId(value: unknown): ObjectId {
  return parseObjectIdValue(
    value,
    "categoryId must be a valid 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseStoreId(value: unknown): ObjectId {
  return parseObjectIdValue(
    value,
    "storeId must be a valid 24-character hexadecimal MongoDB ObjectId.",
  );
}

function assertProductBody(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const unexpectedFields = Object.keys(body).filter(
    (field) => !PRODUCT_BODY_FIELDS.has(field),
  );

  if (unexpectedFields.length > 0) {
    throw new HttpError(
      400,
      `Unexpected field(s) in request body: ${unexpectedFields.join(", ")}.`,
    );
  }

  return body;
}

export function parseCreateProductInput(
  body: unknown,
  options: { storeIdRequired: boolean },
): CreateProductInput {
  const record = assertProductBody(body);

  const productName = parseRequiredString(
    record.productName,
    "productName",
    150,
  );
  const description = parseRequiredString(
    record.description,
    "description",
    5000,
  );
  const imageUrl = parseImageUrl(record.imageUrl);
  const categoryId = parseCategoryId(record.categoryId);
  const regularPrice = parsePositiveNumber(
    record.regularPrice,
    "regularPrice",
  );
  const discountedPrice =
    record.discountedPrice === undefined
      ? undefined
      : parsePositiveNumber(record.discountedPrice, "discountedPrice");

  if (discountedPrice !== undefined && discountedPrice >= regularPrice) {
    throw new HttpError(
      400,
      "discountedPrice must be lower than regularPrice.",
    );
  }

  let storeId: ObjectId | undefined;

  if (record.storeId === undefined) {
    if (options.storeIdRequired) {
      throw new HttpError(400, "storeId is required.");
    }
  } else {
    storeId = parseStoreId(record.storeId);
  }

  const unit = parseRequiredString(record.unit, "unit", 50);
  const stockQuantity = parseStockQuantity(record.stockQuantity);

  const input: CreateProductInput = {
    productName,
    description,
    imageUrl,
    categoryId,
    regularPrice,
    unit,
    stockQuantity,
  };

  if (storeId !== undefined) {
    input.storeId = storeId;
  }

  if (discountedPrice !== undefined) {
    input.discountedPrice = discountedPrice;
  }

  return input;
}

export function parseUpdateProductInput(body: unknown): UpdateProductInput {
  const record = assertProductBody(body);
  const input: UpdateProductInput = {};
  let hasField = false;

  if (record.productName !== undefined) {
    input.productName = parseRequiredString(
      record.productName,
      "productName",
      150,
    );
    hasField = true;
  }

  if (record.description !== undefined) {
    input.description = parseRequiredString(
      record.description,
      "description",
      5000,
    );
    hasField = true;
  }

  if (record.imageUrl !== undefined) {
    input.imageUrl = parseImageUrl(record.imageUrl);
    hasField = true;
  }

  if (record.categoryId !== undefined) {
    input.categoryId = parseCategoryId(record.categoryId);
    hasField = true;
  }

  if (record.storeId !== undefined) {
    input.storeId = parseStoreId(record.storeId);
    hasField = true;
  }

  if (record.regularPrice !== undefined) {
    input.regularPrice = parsePositiveNumber(
      record.regularPrice,
      "regularPrice",
    );
    hasField = true;
  }

  if (record.discountedPrice !== undefined) {
    input.discountedPrice = parsePositiveNumber(
      record.discountedPrice,
      "discountedPrice",
    );
    hasField = true;
  }

  if (
    input.discountedPrice !== undefined &&
    input.regularPrice !== undefined &&
    input.discountedPrice >= input.regularPrice
  ) {
    throw new HttpError(
      400,
      "discountedPrice must be lower than regularPrice.",
    );
  }

  if (record.unit !== undefined) {
    input.unit = parseRequiredString(record.unit, "unit", 50);
    hasField = true;
  }

  if (record.stockQuantity !== undefined) {
    input.stockQuantity = parseStockQuantity(record.stockQuantity);
    hasField = true;
  }

  if (!hasField) {
    throw new HttpError(
      400,
      "At least one product field is required to update.",
    );
  }

  return input;
}

function readSingleQueryValue(
  query: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = query[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new HttpError(400, `${key} must be a single string value.`);
  }

  return value;
}

function parseNonNegativeQueryNumber(
  value: string | undefined,
  key: string,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  const trimmedValue = value.trim();

  if (
    !/^(?:\d+|\d*\.\d+)$/.test(trimmedValue)
  ) {
    throw new HttpError(400, `${key} must be a non-negative number.`);
  }

  const parsedValue = Number(trimmedValue);

  if (!Number.isFinite(parsedValue)) {
    throw new HttpError(400, `${key} must be a non-negative number.`);
  }

  return parsedValue;
}

function parsePositiveIntegerQuery(
  value: string | undefined,
  key: string,
  defaultValue: number,
  maxValue?: number,
): number {
  if (value === undefined) {
    return defaultValue;
  }

  const trimmedValue = value.trim();

  if (!/^[1-9]\d*$/.test(trimmedValue)) {
    throw new HttpError(400, `${key} must be a positive integer.`);
  }

  const parsedValue = Number(trimmedValue);

  if (!Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    throw new HttpError(400, `${key} must be a positive integer.`);
  }

  if (maxValue !== undefined && parsedValue > maxValue) {
    throw new HttpError(
      400,
      `${key} must be between 1 and ${maxValue}.`,
    );
  }

  return parsedValue;
}

function parseAvailability(
  value: string | undefined,
): ProductAvailability | undefined {
  if (value === undefined) {
    return undefined;
  }

  const normalizedValue = value.trim().toLowerCase();

  if (normalizedValue === "in_stock" || normalizedValue === "available") {
    return "in_stock";
  }

  if (
    normalizedValue === "out_of_stock" ||
    normalizedValue === "unavailable"
  ) {
    return "out_of_stock";
  }

  throw new HttpError(
    400,
    "availability must be one of: in_stock, out_of_stock, available, unavailable.",
  );
}

function parseSort(value: string | undefined): ProductSort {
  if (value === undefined) {
    return "newest";
  }

  const normalizedValue = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  switch (normalizedValue) {
    case "newest":
    case "latest":
    case "new":
    case "recent":
    case "created_at_desc":
    case "createdat_desc":
      return "newest";
    case "price_asc":
    case "priceasc":
    case "price_ascending":
    case "price_low_to_high":
    case "pricelowtohigh":
    case "price_low_high":
    case "price_low":
    case "low_to_high":
    case "lowtohigh":
    case "lowest_price":
      return "price_asc";
    case "price_desc":
    case "pricedesc":
    case "price_descending":
    case "price_high_to_low":
    case "pricehightolow":
    case "price_high_low":
    case "price_high":
    case "high_to_low":
    case "hightolow":
    case "highest_price":
      return "price_desc";
    default:
      throw new HttpError(
        400,
        "sort must be one of: newest, price_asc, price_desc.",
      );
  }
}

export function parseProductListQuery(query: unknown): ProductListQuery {
  if (!isRecord(query)) {
    throw new HttpError(400, "Invalid query parameters.");
  }

  const unexpectedParameters = Object.keys(query).filter(
    (key) => !PRODUCT_QUERY_FIELDS.has(key),
  );

  if (unexpectedParameters.length > 0) {
    throw new HttpError(
      400,
      `Unexpected query parameter(s): ${unexpectedParameters.join(", ")}.`,
    );
  }

  const rawSearch = readSingleQueryValue(query, "search");
  let search: string | undefined;

  if (rawSearch !== undefined) {
    search = rawSearch.trim();

    if (search.length === 0) {
      throw new HttpError(400, "search cannot be empty.");
    }

    if (search.length > 200) {
      throw new HttpError(
        400,
        "search must be at most 200 characters.",
      );
    }
  }

  const rawCategoryId = readSingleQueryValue(query, "categoryId");
  const categoryId =
    rawCategoryId === undefined
      ? undefined
      : parseCategoryId(rawCategoryId.trim());

  const rawStoreId = readSingleQueryValue(query, "storeId");
  const storeId =
    rawStoreId === undefined ? undefined : parseStoreId(rawStoreId.trim());

  const minPrice = parseNonNegativeQueryNumber(
    readSingleQueryValue(query, "minPrice"),
    "minPrice",
  );
  const maxPrice = parseNonNegativeQueryNumber(
    readSingleQueryValue(query, "maxPrice"),
    "maxPrice",
  );

  if (
    minPrice !== undefined &&
    maxPrice !== undefined &&
    minPrice > maxPrice
  ) {
    throw new HttpError(
      400,
      "minPrice cannot be greater than maxPrice.",
    );
  }

  const availability = parseAvailability(
    readSingleQueryValue(query, "availability"),
  );
  const sort = parseSort(readSingleQueryValue(query, "sort"));
  const page = parsePositiveIntegerQuery(
    readSingleQueryValue(query, "page"),
    "page",
    1,
  );
  const limit = parsePositiveIntegerQuery(
    readSingleQueryValue(query, "limit"),
    "limit",
    10,
    100,
  );

  const parsedQuery: ProductListQuery = { sort, page, limit };

  if (search !== undefined) {
    parsedQuery.search = search;
  }

  if (categoryId !== undefined) {
    parsedQuery.categoryId = categoryId;
  }

  if (storeId !== undefined) {
    parsedQuery.storeId = storeId;
  }

  if (minPrice !== undefined) {
    parsedQuery.minPrice = minPrice;
  }

  if (maxPrice !== undefined) {
    parsedQuery.maxPrice = maxPrice;
  }

  if (availability !== undefined) {
    parsedQuery.availability = availability;
  }

  return parsedQuery;
}
