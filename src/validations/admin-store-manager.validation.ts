import { ObjectId } from "mongodb";

import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const LIST_QUERY_FIELDS = new Set(["page", "limit"]);

export interface StoreManagerListQuery {
  page: number;
  limit: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseStoreManagerId(rawId: unknown): ObjectId {
  if (
    typeof rawId !== "string" ||
    !OBJECT_ID_PATTERN.test(rawId) ||
    !ObjectId.isValid(rawId)
  ) {
    throw new HttpError(
      400,
      "Invalid user ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
    );
  }

  return new ObjectId(rawId);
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

export function parseStoreManagerListQuery(
  query: unknown,
): StoreManagerListQuery {
  if (!isRecord(query)) {
    throw new HttpError(400, "Invalid query parameters.");
  }

  const unexpectedParameters = Object.keys(query).filter(
    (key) => !LIST_QUERY_FIELDS.has(key),
  );

  if (unexpectedParameters.length > 0) {
    throw new HttpError(
      400,
      `Unexpected query parameter(s): ${unexpectedParameters.join(", ")}.`,
    );
  }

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

  return { page, limit };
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
