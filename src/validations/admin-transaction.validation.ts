import {
  PAYMENT_STATUSES,
  type PaymentStatus,
} from "../constants/domain.js";
import { HttpError } from "../utils/http-error.js";

const LIST_QUERY_FIELDS = new Set(["page", "limit", "paymentStatus"]);
const TRANSACTION_ID_MAX_LENGTH = 200;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;

export interface AdminTransactionListQuery {
  page: number;
  limit: number;
  paymentStatus?: PaymentStatus;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

export function parseAdminTransactionListQuery(
  query: unknown,
): AdminTransactionListQuery {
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
  const rawPaymentStatus = readSingleQueryValue(query, "paymentStatus");
  let paymentStatus: PaymentStatus | undefined;

  if (rawPaymentStatus !== undefined) {
    const trimmedStatus = rawPaymentStatus.trim();

    if (!(PAYMENT_STATUSES as readonly string[]).includes(trimmedStatus)) {
      throw new HttpError(
        400,
        `paymentStatus must be one of: ${PAYMENT_STATUSES.join(", ")}.`,
      );
    }

    paymentStatus = trimmedStatus as PaymentStatus;
  }

  return {
    page,
    limit,
    ...(paymentStatus !== undefined ? { paymentStatus } : {}),
  };
}

export function parseAdminTransactionId(rawId: unknown): string {
  if (typeof rawId !== "string") {
    throw new HttpError(400, "Invalid transaction ID.");
  }

  const transactionId = rawId.trim();

  if (
    transactionId.length === 0 ||
    transactionId.length > TRANSACTION_ID_MAX_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(transactionId)
  ) {
    throw new HttpError(400, "Invalid transaction ID.");
  }

  return transactionId;
}
