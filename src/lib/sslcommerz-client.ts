import { env } from "../config/env.js";

export const SSLCOMMERZ_CURRENCY = "BDT";
export const SSLCOMMERZ_MIN_AMOUNT = 10;
export const SSLCOMMERZ_MAX_AMOUNT = 500000;
export const SSLCOMMERZ_REQUEST_TIMEOUT_MS = 10_000;

export type SslCommerzInitFailureReason =
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "INVALID_RESPONSE"
  | "PROVIDER_REJECTED"
  | "MISSING_GATEWAY_URL"
  | "INVALID_GATEWAY_URL";

export interface SslCommerzInitRequestData {
  transactionId: string;
  amount: number;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  customerAddress: string;
  customerPhone: string;
  productName: string;
  itemCount: number;
}

export type SslCommerzInitResult =
  | {
      ok: true;
      gatewayPageUrl: string;
      gatewaySessionKey?: string;
    }
  | {
      ok: false;
      failureReason: SslCommerzInitFailureReason;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidSslCommerzAmount(amount: unknown): amount is number {
  if (
    typeof amount !== "number" ||
    !Number.isFinite(amount) ||
    amount < SSLCOMMERZ_MIN_AMOUNT ||
    amount > SSLCOMMERZ_MAX_AMOUNT
  ) {
    return false;
  }

  const scaled = amount * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-9;
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

export function buildSslCommerzInitForm(
  data: SslCommerzInitRequestData,
): URLSearchParams {
  const params = new URLSearchParams();

  // Merchant credentials are sent only in the server-to-server POST body.
  params.set("store_id", env.sslCommerz.storeId);
  params.set("store_passwd", env.sslCommerz.storePass);

  params.set("tran_id", data.transactionId);
  params.set("total_amount", data.amount.toFixed(2));
  params.set("currency", SSLCOMMERZ_CURRENCY);
  params.set("success_url", data.successUrl);
  params.set("fail_url", data.failUrl);
  params.set("cancel_url", data.cancelUrl);
  params.set("ipn_url", data.ipnUrl);

  params.set("emi_option", "0");
  params.set("shipping_method", "Courier");
  params.set("num_of_item", String(data.itemCount));
  params.set("product_name", truncate(data.productName, 250));
  params.set("product_category", "Grocery");
  params.set("product_profile", "general");

  params.set("cus_name", truncate(data.customerName, 150));
  params.set("cus_email", truncate(data.customerEmail, 254));
  params.set("cus_add1", truncate(data.customerAddress, 500));
  params.set("cus_add2", "");
  params.set("cus_city", "Dhaka");
  params.set("cus_state", "Dhaka");
  params.set("cus_postcode", "1000");
  params.set("cus_country", "Bangladesh");
  params.set("cus_phone", truncate(data.customerPhone, 30));
  params.set("cus_fax", "");

  params.set("ship_name", truncate(data.customerName, 150));
  params.set("ship_add1", truncate(data.customerAddress, 500));
  params.set("ship_add2", "");
  params.set("ship_city", "Dhaka");
  params.set("ship_state", "Dhaka");
  params.set("ship_postcode", "1000");
  params.set("ship_country", "Bangladesh");

  params.set("value_a", data.orderId);
  params.set("value_b", truncate(data.orderNumber, 100));
  params.set("value_c", data.customerId);

  return params;
}

function isValidGatewayPageUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== "string") {
    return false;
  }

  const trimmed = rawUrl.trim();

  if (trimmed.length === 0 || trimmed.length > 2048) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    const expectedHost = new URL(env.sslCommerz.baseUrl).hostname;

    return (
      parsed.protocol === "https:" &&
      parsed.hostname === expectedHost &&
      (parsed.port === "" || parsed.port === "443") &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
}

/**
 * Calls the official SSLCommerz Hosted Payment Session API with a bounded
 * timeout. Provider errors, request bodies, credentials, and raw responses
 * are never logged or returned to callers.
 */
export async function initiateSslCommerzSession(
  data: SslCommerzInitRequestData,
): Promise<SslCommerzInitResult> {
  const form = buildSslCommerzInitForm(data);
  let response: globalThis.Response;

  try {
    response = await fetch(env.sslCommerz.endpoints.initUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(SSLCOMMERZ_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");

    return {
      ok: false,
      failureReason: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
    };
  }

  if (!response.ok) {
    return { ok: false, failureReason: "HTTP_ERROR" };
  }

  let parsedBody: unknown;

  try {
    const text = await response.text();

    if (text.length > 100_000) {
      return { ok: false, failureReason: "INVALID_RESPONSE" };
    }

    parsedBody = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");

    return {
      ok: false,
      failureReason: isTimeout ? "TIMEOUT" : "INVALID_RESPONSE",
    };
  }

  if (!isRecord(parsedBody)) {
    return { ok: false, failureReason: "INVALID_RESPONSE" };
  }

  if (typeof parsedBody.status !== "string") {
    return { ok: false, failureReason: "INVALID_RESPONSE" };
  }

  if (parsedBody.status.trim().toUpperCase() !== "SUCCESS") {
    return { ok: false, failureReason: "PROVIDER_REJECTED" };
  }

  if (
    parsedBody.GatewayPageURL === undefined ||
    parsedBody.GatewayPageURL === null ||
    (typeof parsedBody.GatewayPageURL === "string" &&
      parsedBody.GatewayPageURL.trim().length === 0)
  ) {
    return { ok: false, failureReason: "MISSING_GATEWAY_URL" };
  }

  if (!isValidGatewayPageUrl(parsedBody.GatewayPageURL)) {
    return { ok: false, failureReason: "INVALID_GATEWAY_URL" };
  }

  const gatewaySessionKey =
    typeof parsedBody.sessionkey === "string" &&
    parsedBody.sessionkey.trim().length > 0 &&
    parsedBody.sessionkey.length <= 512
      ? parsedBody.sessionkey
      : undefined;

  return {
    ok: true,
    gatewayPageUrl: parsedBody.GatewayPageURL.trim(),
    ...(gatewaySessionKey !== undefined ? { gatewaySessionKey } : {}),
  };
}

export type SslCommerzProviderFailureReason =
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "HTTP_ERROR"
  | "INVALID_RESPONSE";

export type SslCommerzPaymentRejectionReason =
  | "INVALID_VALIDATION_STATUS"
  | "TRAN_ID_MISMATCH"
  | "VAL_ID_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "CURRENCY_MISMATCH";

export type SslCommerzStatusRejectionReason =
  | "TRANSACTION_NOT_FOUND"
  | "TRAN_ID_MISMATCH"
  | "AMOUNT_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "UNSUPPORTED_TRANSACTION_STATUS";

export type SupportedSslCommerzStatus =
  | "VALID"
  | "VALIDATED"
  | "FAILED"
  | "CANCELLED";

export interface VerifiedSslCommerzPayment {
  transactionId: string;
  valId: string;
  amount: number;
  currency: "BDT";
  gatewayStatus: "VALID" | "VALIDATED";
  riskLevel: 0 | 1;
  bankTranId?: string;
  gatewayPaymentTime?: Date;
}

export type SslCommerzPaymentValidationResult =
  | { outcome: "verified"; details: VerifiedSslCommerzPayment }
  | { outcome: "rejected"; reason: SslCommerzPaymentRejectionReason }
  | { outcome: "unavailable"; reason: SslCommerzProviderFailureReason };

export interface SslCommerzTransactionStatusDetails {
  transactionId: string;
  status: SupportedSslCommerzStatus;
  amount: number;
  currency: "BDT";
  riskLevel: 0 | 1;
  valId?: string;
  bankTranId?: string;
  gatewayPaymentTime?: Date;
}

export type SslCommerzTransactionStatusResult =
  | { outcome: "verified"; details: SslCommerzTransactionStatusDetails }
  | { outcome: "rejected"; reason: SslCommerzStatusRejectionReason }
  | { outcome: "unavailable"; reason: SslCommerzProviderFailureReason };

const SSLCOMMERZ_MAX_RESPONSE_LENGTH = 100_000;
const PROVIDER_TOKEN_MAX_LENGTH = 128;
const PROVIDER_CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;
const PROVIDER_STATUS_PATTERN = /^[A-Z][A-Z_]{0,31}$/;
const SUPPORTED_STATUSES: readonly SupportedSslCommerzStatus[] = [
  "VALID",
  "VALIDATED",
  "FAILED",
  "CANCELLED",
];

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

async function fetchSslCommerzJson(
  url: URL,
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; reason: SslCommerzProviderFailureReason }
> {
  let response: globalThis.Response;

  try {
    response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(SSLCOMMERZ_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    return {
      ok: false,
      reason: isTimeoutError(error) ? "TIMEOUT" : "NETWORK_ERROR",
    };
  }

  if (!response.ok) {
    return { ok: false, reason: "HTTP_ERROR" };
  }

  let text: string;

  try {
    text = await response.text();
  } catch (error) {
    return {
      ok: false,
      reason: isTimeoutError(error) ? "TIMEOUT" : "INVALID_RESPONSE",
    };
  }

  if (text.length === 0 || text.length > SSLCOMMERZ_MAX_RESPONSE_LENGTH) {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }

  if (!isRecord(parsed)) {
    return { ok: false, reason: "INVALID_RESPONSE" };
  }

  return { ok: true, body: parsed };
}

function parseProviderToken(
  value: unknown,
): { ok: true; value?: string } | { ok: false } {
  if (value === undefined || value === null) {
    return { ok: true };
  }

  if (typeof value !== "string") {
    return { ok: false };
  }

  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return { ok: true };
  }

  if (
    trimmed.length > PROVIDER_TOKEN_MAX_LENGTH ||
    PROVIDER_CONTROL_CHARACTER_PATTERN.test(trimmed)
  ) {
    return { ok: false };
  }

  return { ok: true, value: trimmed };
}

function parseProviderAmount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 && value <= 1_000_000_000
      ? value
      : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    if (!/^\d{1,9}(?:\.\d{1,4})?$/.test(trimmed)) {
      return null;
    }

    const parsed = Number(trimmed);

    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1_000_000_000
      ? parsed
      : null;
  }

  return null;
}

function providerAmountsMatch(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= 1e-6;
}

function parseProviderRiskLevel(
  value: unknown,
): { ok: true; value: 0 | 1 } | { ok: false } {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: 0 };
  }

  if (value === 0 || value === 1) {
    return { ok: true, value };
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    if (trimmed === "0") {
      return { ok: true, value: 0 };
    }

    if (trimmed === "1") {
      return { ok: true, value: 1 };
    }
  }

  return { ok: false };
}

function normalizeProviderStatus(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toUpperCase().replace(/^CANCELED$/, "CANCELLED");

  if (!PROVIDER_STATUS_PATTERN.test(normalized)) {
    return null;
  }

  return normalized;
}

function parseGatewayPaymentTime(...values: unknown[]): Date | undefined {
  for (const value of values) {
    if (typeof value !== "string") {
      continue;
    }

    const trimmed = value.trim();

    if (trimmed.length === 0 || trimmed.length > 64) {
      continue;
    }

    const parsed = new Date(trimmed);

    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }

    const normalized = new Date(trimmed.replace(" ", "T"));

    if (!Number.isNaN(normalized.getTime())) {
      return normalized;
    }
  }

  return undefined;
}

function parseCurrency(
  value: unknown,
): { ok: true; currency: "BDT" } | { ok: false; kind: "missing" | "mismatch" } {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, kind: "missing" };
  }

  if (value.trim().toUpperCase() !== SSLCOMMERZ_CURRENCY) {
    return { ok: false, kind: "mismatch" };
  }

  return { ok: true, currency: "BDT" };
}

/**
 * Verifies a successful payment using the official SSLCommerz Order
 * Validation API. Credentials remain confined to the server-to-server query
 * string and are never logged or returned.
 */
export async function validateSslCommerzPayment(input: {
  valId: string;
  transactionId: string;
  expectedAmount: number;
}): Promise<SslCommerzPaymentValidationResult> {
  const url = new URL(env.sslCommerz.endpoints.validationUrl);
  url.searchParams.set("val_id", input.valId);
  url.searchParams.set("store_id", env.sslCommerz.storeId);
  url.searchParams.set("store_passwd", env.sslCommerz.storePass);
  url.searchParams.set("format", "json");

  const fetched = await fetchSslCommerzJson(url);

  if (!fetched.ok) {
    return { outcome: "unavailable", reason: fetched.reason };
  }

  const body = fetched.body;
  const status = normalizeProviderStatus(body.status);

  if (status === null) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  if (status !== "VALID" && status !== "VALIDATED") {
    return { outcome: "rejected", reason: "INVALID_VALIDATION_STATUS" };
  }

  const tranId = parseProviderToken(body.tran_id);

  if (!tranId.ok || tranId.value === undefined) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  if (tranId.value !== input.transactionId) {
    return { outcome: "rejected", reason: "TRAN_ID_MISMATCH" };
  }

  const valId = parseProviderToken(body.val_id);

  if (!valId.ok || valId.value === undefined) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  if (valId.value !== input.valId) {
    return { outcome: "rejected", reason: "VAL_ID_MISMATCH" };
  }

  const amount = parseProviderAmount(body.amount);

  if (amount === null) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  if (!providerAmountsMatch(amount, input.expectedAmount)) {
    return { outcome: "rejected", reason: "AMOUNT_MISMATCH" };
  }

  const currency = parseCurrency(body.currency);

  if (!currency.ok) {
    return currency.kind === "missing"
      ? { outcome: "unavailable", reason: "INVALID_RESPONSE" }
      : { outcome: "rejected", reason: "CURRENCY_MISMATCH" };
  }

  const riskLevel = parseProviderRiskLevel(body.risk_level);

  if (!riskLevel.ok) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const bankTranId = parseProviderToken(body.bank_tran_id);

  if (!bankTranId.ok) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const gatewayPaymentTime = parseGatewayPaymentTime(
    body.tran_date,
    body.validated_on,
  );

  return {
    outcome: "verified",
    details: {
      transactionId: input.transactionId,
      valId: input.valId,
      amount,
      currency: "BDT",
      gatewayStatus: status,
      riskLevel: riskLevel.value,
      ...(bankTranId.value !== undefined
        ? { bankTranId: bankTranId.value }
        : {}),
      ...(gatewayPaymentTime !== undefined ? { gatewayPaymentTime } : {}),
    },
  };
}

/**
 * Verifies the current provider-side status of a transaction using the
 * official SSLCommerz merchant transaction validation/status API. This is used
 * for failed/cancelled callbacks and never trusts callback-supplied status,
 * amount, currency, signature, or identity fields.
 */
function isFlatTransactionStatusResponse(
  body: Record<string, unknown>,
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(body, "tran_id") &&
    Object.prototype.hasOwnProperty.call(body, "status") &&
    Object.prototype.hasOwnProperty.call(body, "amount") &&
    Object.prototype.hasOwnProperty.call(body, "currency")
  );
}

function verifyTransactionStatusRecord(
  record: Record<string, unknown>,
  input: { transactionId: string; expectedAmount: number },
): SslCommerzTransactionStatusResult {
  const status = normalizeProviderStatus(record.status);

  if (status === null) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const amount = parseProviderAmount(record.amount);

  if (amount === null) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  if (!providerAmountsMatch(amount, input.expectedAmount)) {
    return { outcome: "rejected", reason: "AMOUNT_MISMATCH" };
  }

  const currency = parseCurrency(record.currency);

  if (!currency.ok) {
    return currency.kind === "missing"
      ? { outcome: "unavailable", reason: "INVALID_RESPONSE" }
      : { outcome: "rejected", reason: "CURRENCY_MISMATCH" };
  }

  if (!SUPPORTED_STATUSES.includes(status as SupportedSslCommerzStatus)) {
    return { outcome: "rejected", reason: "UNSUPPORTED_TRANSACTION_STATUS" };
  }

  const riskLevel = parseProviderRiskLevel(record.risk_level);

  if (!riskLevel.ok) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const valId = parseProviderToken(record.val_id);

  if (!valId.ok) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const bankTranId = parseProviderToken(record.bank_tran_id);

  if (!bankTranId.ok) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  const gatewayPaymentTime = parseGatewayPaymentTime(
    record.tran_date,
    record.validated_on,
  );

  return {
    outcome: "verified",
    details: {
      transactionId: input.transactionId,
      status: status as SupportedSslCommerzStatus,
      amount,
      currency: "BDT",
      riskLevel: riskLevel.value,
      ...(valId.value !== undefined ? { valId: valId.value } : {}),
      ...(bankTranId.value !== undefined
        ? { bankTranId: bankTranId.value }
        : {}),
      ...(gatewayPaymentTime !== undefined ? { gatewayPaymentTime } : {}),
    },
  };
}

export async function verifySslCommerzTransactionStatus(input: {
  transactionId: string;
  expectedAmount: number;
}): Promise<SslCommerzTransactionStatusResult> {
  const url = new URL(env.sslCommerz.endpoints.transactionStatusUrl);
  url.searchParams.set("tran_id", input.transactionId);
  url.searchParams.set("store_id", env.sslCommerz.storeId);
  url.searchParams.set("store_passwd", env.sslCommerz.storePass);
  url.searchParams.set("format", "json");

  const fetched = await fetchSslCommerzJson(url);

  if (!fetched.ok) {
    return { outcome: "unavailable", reason: fetched.reason };
  }

  const body = fetched.body;
  let record: Record<string, unknown>;

  if (Array.isArray(body.element)) {
    const records = body.element;

    if (records.length === 0) {
      return { outcome: "rejected", reason: "TRANSACTION_NOT_FOUND" };
    }

    const matchingRecords = records.filter((candidate) => {
      if (!isRecord(candidate)) {
        return false;
      }

      const tranId = parseProviderToken(candidate.tran_id);
      return tranId.ok && tranId.value === input.transactionId;
    });

    if (matchingRecords.length === 0) {
      return { outcome: "rejected", reason: "TRAN_ID_MISMATCH" };
    }

    if (matchingRecords.length !== 1) {
      return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
    }

    const matchedRecord = matchingRecords[0];

    if (!isRecord(matchedRecord)) {
      return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
    }

    record = matchedRecord;
  } else if (body.element !== undefined) {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  } else if (
    body.no_of_trans_found === 0 ||
    body.no_of_trans_found === "0" ||
    (typeof body.status === "string" &&
      ["INVALID_TRANSACTION", "NOT_FOUND"].includes(
        body.status.trim().toUpperCase(),
      ))
  ) {
    return { outcome: "rejected", reason: "TRANSACTION_NOT_FOUND" };
  } else if (isFlatTransactionStatusResponse(body)) {
    const tranId = parseProviderToken(body.tran_id);

    if (!tranId.ok || tranId.value === undefined) {
      return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
    }

    if (tranId.value !== input.transactionId) {
      return { outcome: "rejected", reason: "TRAN_ID_MISMATCH" };
    }

    record = body;
  } else {
    return { outcome: "unavailable", reason: "INVALID_RESPONSE" };
  }

  return verifyTransactionStatusRecord(record, input);
}
