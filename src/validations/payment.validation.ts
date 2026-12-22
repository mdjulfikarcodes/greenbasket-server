import { ObjectId } from "mongodb";

import { HttpError } from "../utils/http-error.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const PAYMENT_INIT_FIELDS = new Set(["orderId"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface PaymentInitInput {
  orderId: ObjectId;
}

/**
 * Accepts only `orderId` from the client. Amounts, currency, customer
 * identity, payment status, and all other fields are rejected so they can
 * never influence payment initialization.
 */
export function parsePaymentInitInput(body: unknown): PaymentInitInput {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const unexpectedFields = Object.keys(body).filter(
    (field) => !PAYMENT_INIT_FIELDS.has(field),
  );

  if (unexpectedFields.length > 0) {
    throw new HttpError(
      400,
      `Unexpected field(s) in request body: ${unexpectedFields.join(", ")}.`,
    );
  }

  if (body.orderId === undefined || body.orderId === null) {
    throw new HttpError(400, "orderId is required.");
  }

  if (
    typeof body.orderId !== "string" ||
    !OBJECT_ID_PATTERN.test(body.orderId) ||
    !ObjectId.isValid(body.orderId)
  ) {
    throw new HttpError(
      400,
      "Invalid order ID. Expected a 24-character hexadecimal MongoDB ObjectId.",
    );
  }

  return { orderId: new ObjectId(body.orderId) };
}

const CALLBACK_TRANSACTION_ID_MAX_LENGTH = 100;
const CALLBACK_VALIDATION_ID_MAX_LENGTH = 256;
const CALLBACK_CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;

export type PaymentCallbackKind = "success" | "fail" | "cancel" | "ipn";

export interface PaymentCallbackInput {
  transactionId: string;
  validationId?: string;
}

function parseRequiredCallbackString(
  value: unknown,
  fieldName: "tran_id" | "val_id",
  maxLength: number,
): string {
  if (value === undefined || value === null) {
    throw new HttpError(400, `${fieldName} is required.`);
  }

  if (typeof value !== "string") {
    throw new HttpError(400, "Invalid payment callback payload.");
  }

  const trimmed = value.trim();

  if (trimmed.length === 0) {
    throw new HttpError(400, `${fieldName} is required.`);
  }

  if (
    trimmed.length > maxLength ||
    CALLBACK_CONTROL_CHARACTER_PATTERN.test(trimmed)
  ) {
    throw new HttpError(400, "Invalid payment callback payload.");
  }

  return trimmed;
}

/**
 * Reads only the transaction and validation identifiers from SSLCommerz
 * callback/IPN payloads. Callback-supplied status, amount, currency, risk,
 * customer identity, and hash/signature fields are ignored and never trusted.
 */
export function parsePaymentCallbackInput(
  body: unknown,
  kind: PaymentCallbackKind,
): PaymentCallbackInput {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a form payload.");
  }

  const transactionId = parseRequiredCallbackString(
    body.tran_id,
    "tran_id",
    CALLBACK_TRANSACTION_ID_MAX_LENGTH,
  );

  if (kind === "success") {
    const validationId = parseRequiredCallbackString(
      body.val_id,
      "val_id",
      CALLBACK_VALIDATION_ID_MAX_LENGTH,
    );

    return { transactionId, validationId };
  }

  if (kind === "ipn") {
    if (body.val_id === undefined || body.val_id === null) {
      return { transactionId };
    }

    if (typeof body.val_id !== "string") {
      throw new HttpError(400, "Invalid payment callback payload.");
    }

    const trimmed = body.val_id.trim();

    if (trimmed.length === 0) {
      return { transactionId };
    }

    if (
      trimmed.length > CALLBACK_VALIDATION_ID_MAX_LENGTH ||
      CALLBACK_CONTROL_CHARACTER_PATTERN.test(trimmed)
    ) {
      throw new HttpError(400, "Invalid payment callback payload.");
    }

    return { transactionId, validationId: trimmed };
  }

  return { transactionId };
}
