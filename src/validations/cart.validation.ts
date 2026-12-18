import { ObjectId } from "mongodb";

import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const ADD_CART_ITEM_FIELDS = new Set(["productId", "quantity"]);
const UPDATE_CART_ITEM_FIELDS = new Set(["quantity"]);

export interface AddCartItemInput {
  productId: ObjectId;
  quantity: number;
}

export interface UpdateCartItemInput {
  quantity: number;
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

export function parseCartProductId(rawId: unknown): ObjectId {
  return parseObjectIdValue(
    rawId,
    "Invalid product ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseBodyProductId(value: unknown): ObjectId {
  if (value === undefined || value === null) {
    throw new HttpError(400, "productId is required.");
  }

  return parseObjectIdValue(
    value,
    "productId must be a valid 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseQuantity(value: unknown): number {
  if (value === undefined || value === null) {
    throw new HttpError(400, "quantity is required.");
  }

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new HttpError(400, "quantity must be a positive integer.");
  }

  return value;
}

function assertCartBody(
  body: unknown,
  allowedFields: ReadonlySet<string>,
): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const unexpectedFields = Object.keys(body).filter(
    (field) => !allowedFields.has(field),
  );

  if (unexpectedFields.length > 0) {
    throw new HttpError(
      400,
      `Unexpected field(s) in request body: ${unexpectedFields.join(", ")}.`,
    );
  }

  return body;
}

export function parseAddCartItemInput(body: unknown): AddCartItemInput {
  const record = assertCartBody(body, ADD_CART_ITEM_FIELDS);

  return {
    productId: parseBodyProductId(record.productId),
    quantity: parseQuantity(record.quantity),
  };
}

export function parseUpdateCartItemInput(body: unknown): UpdateCartItemInput {
  const record = assertCartBody(body, UPDATE_CART_ITEM_FIELDS);

  return {
    quantity: parseQuantity(record.quantity),
  };
}

export function assertEmptyRequestBody(body: unknown): void {
  if (body === undefined || body === null) {
    return;
  }

  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const suppliedFields = Object.keys(body);

  if (suppliedFields.length > 0) {
    throw new HttpError(
      400,
      `Request body fields are not accepted for this operation: ${suppliedFields.join(", ")}.`,
    );
  }
}

export function assertNoQueryParameters(query: unknown): void {
  if (query === undefined || query === null) {
    return;
  }

  if (!isRecord(query)) {
    throw new HttpError(400, "Invalid query parameters.");
  }

  const suppliedParameters = Object.keys(query);

  if (suppliedParameters.length > 0) {
    throw new HttpError(
      400,
      `Unexpected query parameter(s): ${suppliedParameters.join(", ")}.`,
    );
  }
}
