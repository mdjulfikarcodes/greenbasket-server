import { ObjectId } from "mongodb";

import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  type OrderStatus,
  type PaymentMethod,
} from "../constants/domain.js";
import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const DELIVERY_CONTACT_NUMBER_PATTERN =
  /^(?=.*\d)[+0-9(][0-9+\-(). ]{4,29}$/;

const CREATE_ORDER_FIELDS = new Set(["deliveryInfo", "paymentMethod"]);
const DELIVERY_INFO_FIELDS = new Set([
  "customerName",
  "contactNumber",
  "address",
]);
const ORDER_STATUS_UPDATE_FIELDS = new Set(["orderStatus"]);
const ORDER_QUERY_FIELDS = new Set(["page", "limit"]);

export interface CreateOrderInput {
  deliveryInfo: {
    customerName: string;
    contactNumber: string;
    address: string;
  };
  paymentMethod: PaymentMethod;
}

export interface UpdateOrderStatusInput {
  orderStatus: OrderStatus;
}

export interface StoreManagerOrderListQuery {
  page: number;
  limit: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

  if (!DELIVERY_CONTACT_NUMBER_PATTERN.test(contactNumber)) {
    throw new HttpError(
      400,
      "contactNumber must be a valid phone number of 5-30 characters using digits, spaces, +, -, parentheses, or dots, and must contain at least one digit.",
    );
  }

  return contactNumber;
}

function assertAllowedBodyFields(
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

export function parseOrderId(rawId: unknown): ObjectId {
  return parseObjectIdValue(
    rawId,
    "Invalid order ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
  );
}

function parsePaymentMethod(value: unknown): PaymentMethod {
  if (value === undefined || value === null) {
    throw new HttpError(400, "paymentMethod is required.");
  }

  if (
    typeof value !== "string" ||
    !(PAYMENT_METHODS as readonly string[]).includes(value)
  ) {
    throw new HttpError(
      400,
      `paymentMethod must be one of: ${PAYMENT_METHODS.join(", ")}.`,
    );
  }

  return value as PaymentMethod;
}

function parseDeliveryInfo(value: unknown): CreateOrderInput["deliveryInfo"] {
  if (value === undefined || value === null) {
    throw new HttpError(400, "deliveryInfo is required.");
  }

  if (!isRecord(value)) {
    throw new HttpError(400, "deliveryInfo must be a JSON object.");
  }

  const unexpectedFields = Object.keys(value).filter(
    (field) => !DELIVERY_INFO_FIELDS.has(field),
  );

  if (unexpectedFields.length > 0) {
    throw new HttpError(
      400,
      `Unexpected field(s) in deliveryInfo: ${unexpectedFields.join(", ")}.`,
    );
  }

  return {
    customerName: parseRequiredString(value.customerName, "customerName", 150),
    contactNumber: parseContactNumber(value.contactNumber),
    address: parseRequiredString(value.address, "address", 500),
  };
}

export function parseCreateOrderInput(body: unknown): CreateOrderInput {
  const record = assertAllowedBodyFields(body, CREATE_ORDER_FIELDS);

  return {
    deliveryInfo: parseDeliveryInfo(record.deliveryInfo),
    paymentMethod: parsePaymentMethod(record.paymentMethod),
  };
}

export function parseUpdateOrderStatusInput(
  body: unknown,
): UpdateOrderStatusInput {
  const record = assertAllowedBodyFields(body, ORDER_STATUS_UPDATE_FIELDS);

  if (record.orderStatus === undefined || record.orderStatus === null) {
    throw new HttpError(400, "orderStatus is required.");
  }

  if (
    typeof record.orderStatus !== "string" ||
    !(ORDER_STATUSES as readonly string[]).includes(record.orderStatus)
  ) {
    throw new HttpError(
      400,
      `orderStatus must be one of: ${ORDER_STATUSES.join(", ")}.`,
    );
  }

  return {
    orderStatus: record.orderStatus as OrderStatus,
  };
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
    throw new HttpError(400, `${key} must be between 1 and ${maxValue}.`);
  }

  return parsedValue;
}

export function parseOrderListQuery(query: unknown): StoreManagerOrderListQuery {
  if (!isRecord(query)) {
    throw new HttpError(400, "Invalid query parameters.");
  }

  const unexpectedParameters = Object.keys(query).filter(
    (key) => !ORDER_QUERY_FIELDS.has(key),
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
