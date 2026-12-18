import { ObjectId } from "mongodb";

import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_NUMBER_PATTERN = /^[+0-9][0-9+\-().\s]{4,29}$/;

const CREATE_STORE_FIELDS = new Set([
  "storeName",
  "description",
  "address",
  "contactNumber",
  "email",
  "storeManagerId",
]);

const UPDATE_STORE_FIELDS = new Set([
  ...CREATE_STORE_FIELDS,
  "isActive",
]);

const STORE_QUERY_FIELDS = new Set(["page", "limit"]);

export interface CreateStoreInput {
  storeName: string;
  description: string;
  address: string;
  contactNumber: string;
  email?: string;
  storeManagerId: ObjectId;
}

export interface UpdateStoreInput extends Partial<CreateStoreInput> {
  isActive?: boolean;
}

export interface StoreListQuery {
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

export function parseStoreId(rawId: unknown): ObjectId {
  return parseObjectIdValue(
    rawId,
    "Invalid store ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseStoreManagerIdValue(value: unknown): ObjectId {
  return parseObjectIdValue(
    value,
    "storeManagerId must be a valid 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parseRequiredString(
  value: unknown,
  fieldName: string,
  maxLength: number,
): string {
  if (value === undefined || value === null) {
    throw new HttpError(400, `${fieldName} is required.`);
  }

  if (typeof value !== "string") {
    throw new HttpError(400, `${fieldName} must be a string.`);
  }

  const trimmedValue = value.trim();

  if (trimmedValue.length === 0) {
    throw new HttpError(400, `${fieldName} cannot be empty.`);
  }

  if (trimmedValue.length > maxLength) {
    throw new HttpError(
      400,
      `${fieldName} must be at most ${maxLength} characters.`,
    );
  }

  return trimmedValue;
}

function parseContactNumber(value: unknown): string {
  const contactNumber = parseRequiredString(value, "contactNumber", 30);

  if (!CONTACT_NUMBER_PATTERN.test(contactNumber)) {
    throw new HttpError(
      400,
      "contactNumber must be a valid phone number of 5-30 characters using digits, spaces, +, -, parentheses, or dots.",
    );
  }

  return contactNumber;
}

function parseEmail(value: unknown): string {
  if (value === undefined || value === null) {
    throw new HttpError(400, "email is required.");
  }

  if (typeof value !== "string") {
    throw new HttpError(400, "email must be a string.");
  }

  const trimmedValue = value.trim();

  if (trimmedValue.length === 0) {
    throw new HttpError(400, "email cannot be empty.");
  }

  if (trimmedValue.length > 254) {
    throw new HttpError(400, "email must be at most 254 characters.");
  }

  if (!EMAIL_PATTERN.test(trimmedValue)) {
    throw new HttpError(400, "email must be a valid email address.");
  }

  return trimmedValue;
}

function assertStoreBody(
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

export function parseCreateStoreInput(body: unknown): CreateStoreInput {
  const record = assertStoreBody(body, CREATE_STORE_FIELDS);

  if (record.storeManagerId === undefined || record.storeManagerId === null) {
    throw new HttpError(400, "storeManagerId is required.");
  }

  const input: CreateStoreInput = {
    storeName: parseRequiredString(record.storeName, "storeName", 150),
    description: parseRequiredString(record.description, "description", 2000),
    address: parseRequiredString(record.address, "address", 500),
    contactNumber: parseContactNumber(record.contactNumber),
    storeManagerId: parseStoreManagerIdValue(record.storeManagerId),
  };

  if (record.email !== undefined) {
    input.email = parseEmail(record.email);
  }

  return input;
}

export function parseUpdateStoreInput(body: unknown): UpdateStoreInput {
  const record = assertStoreBody(body, UPDATE_STORE_FIELDS);
  const input: UpdateStoreInput = {};
  let hasField = false;

  if (record.storeName !== undefined) {
    input.storeName = parseRequiredString(
      record.storeName,
      "storeName",
      150,
    );
    hasField = true;
  }

  if (record.description !== undefined) {
    input.description = parseRequiredString(
      record.description,
      "description",
      2000,
    );
    hasField = true;
  }

  if (record.address !== undefined) {
    input.address = parseRequiredString(record.address, "address", 500);
    hasField = true;
  }

  if (record.contactNumber !== undefined) {
    input.contactNumber = parseContactNumber(record.contactNumber);
    hasField = true;
  }

  if (record.email !== undefined) {
    input.email = parseEmail(record.email);
    hasField = true;
  }

  if (record.storeManagerId !== undefined) {
    input.storeManagerId = parseStoreManagerIdValue(record.storeManagerId);
    hasField = true;
  }

  if (record.isActive !== undefined) {
    if (typeof record.isActive !== "boolean") {
      throw new HttpError(400, "isActive must be a boolean.");
    }

    input.isActive = record.isActive;
    hasField = true;
  }

  if (!hasField) {
    throw new HttpError(
      400,
      "At least one store field is required to update.",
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

export function parseStoreListQuery(query: unknown): StoreListQuery {
  if (!isRecord(query)) {
    throw new HttpError(400, "Invalid query parameters.");
  }

  const unexpectedParameters = Object.keys(query).filter(
    (key) => !STORE_QUERY_FIELDS.has(key),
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
