import { randomUUID } from "node:crypto";

import {
  ThinkingLevel,
  type GenerateContentParameters,
} from "@google/genai";
import type { Request, RequestHandler, Response } from "express";

import { GeminiConfigurationError } from "../config/gemini.js";
import {
  getGeminiClient,
  getGeminiModel,
  isGeminiConfigured,
} from "../lib/gemini-client.js";
import {
  AI_ASSISTANT_MAX_OUTPUT_TOKENS,
  AI_ASSISTANT_REQUEST_TIMEOUT_MS,
  AI_ASSISTANT_TEMPERATURE,
  AI_ASSISTANT_TOP_K,
  AI_ASSISTANT_TOP_P,
  GroceryAssistantOutputError,
  buildGroceryAssistantPrompt,
  fetchGroceryCatalogue,
  parseGroceryAssistantOutput,
  resolveRecommendedProducts,
  type GroceryCatalogue,
} from "../lib/grocery-assistant.js";
import {
  AI_ASSISTANT_MAX_ATTEMPTS,
  runWithBoundedRetry,
} from "../lib/provider-retry.js";
import { mapMongoError } from "../utils/http-error.js";
import { parseGroceryAssistantInput } from "../validations/ai-grocery-assistant.validation.js";

export {
  AI_ASSISTANT_MAX_ATTEMPTS,
  AI_ASSISTANT_RETRY_DELAY_MS,
} from "../lib/provider-retry.js";

const ASSISTANT_UNAVAILABLE_MESSAGE =
  "The AI grocery assistant is temporarily unavailable. Please try again later.";
const ASSISTANT_BUSY_MESSAGE =
  "The AI grocery assistant is receiving too many requests right now. Please try again shortly.";
const ASSISTANT_TIMEOUT_MESSAGE =
  "The AI grocery assistant took too long to respond. Please try again.";
const ASSISTANT_INVALID_OUTPUT_MESSAGE =
  "The AI grocery assistant returned an invalid response. Please try again.";
const ASSISTANT_PROVIDER_ERROR_MESSAGE =
  "The AI grocery assistant is currently unavailable. Please try again later.";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;
const SAFE_ERROR_CODE_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
const GOOGLE_RPC_STATUS_CODES = new Set([
  "OK",
  "CANCELLED",
  "UNKNOWN",
  "INVALID_ARGUMENT",
  "DEADLINE_EXCEEDED",
  "NOT_FOUND",
  "ALREADY_EXISTS",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "FAILED_PRECONDITION",
  "ABORTED",
  "OUT_OF_RANGE",
  "UNIMPLEMENTED",
  "INTERNAL",
  "UNAVAILABLE",
  "DATA_LOSS",
  "UNAUTHENTICATED",
  "OVERLOADED",
]);

export interface GroceryAssistantDependencies {
  isConfigured: () => boolean;
  getModel: () => string;
  fetchCatalogue: (message: string) => Promise<GroceryCatalogue>;
  generateContent: (request: {
    model: string;
    systemInstruction: string;
    contents: string;
  }) => Promise<string>;
  /** Test hook for the retry delay; defaults to a real 750 ms timer. */
  retrySleep?: (delayMs: number) => Promise<void>;
}

type AssistantFailureCategory =
  | "configuration_error"
  | "provider_authentication_error"
  | "provider_quota_error"
  | "provider_model_error"
  | "provider_invalid_request_error"
  | "provider_unavailable_error"
  | "provider_server_error"
  | "timeout_error"
  | "network_error"
  | "invalid_model_output"
  | "unknown_error";

interface SafeAssistantError {
  status: number;
  message: string;
  logReason: string;
  category: AssistantFailureCategory;
  providerStatus?: number;
  providerErrorCode?: string;
  networkErrorCode?: string;
}

interface AssistantRequestContext {
  requestId: string;
  model?: string;
}

interface ProviderErrorMetadata {
  providerStatus?: number;
  providerCode?: string;
  providerReason?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveRequestId(request: Request): string {
  const candidate = request.get("x-request-id")?.trim();

  if (candidate !== undefined && REQUEST_ID_PATTERN.test(candidate)) {
    return candidate;
  }

  return randomUUID();
}

function normalizeHttpStatus(rawStatus: unknown): number | undefined {
  if (
    typeof rawStatus === "number" &&
    Number.isInteger(rawStatus) &&
    rawStatus >= 100 &&
    rawStatus <= 599
  ) {
    return rawStatus;
  }

  if (typeof rawStatus === "string" && /^\d{3}$/.test(rawStatus)) {
    return Number(rawStatus);
  }

  return undefined;
}

function getProviderStatus(error: unknown): number | undefined {
  if (!isRecord(error)) {
    return undefined;
  }

  return normalizeHttpStatus(error.status);
}

function isSafeErrorCode(value: unknown): value is string {
  return typeof value === "string" && SAFE_ERROR_CODE_PATTERN.test(value);
}

function normalizeRpcStatusCode(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim().toUpperCase();
  return GOOGLE_RPC_STATUS_CODES.has(normalized) ? normalized : undefined;
}

function parseStructuredError(
  value: unknown,
): Record<string, unknown> | undefined {
  if (isRecord(value)) {
    return value;
  }

  if (typeof value !== "string") {
    return undefined;
  }

  const text = value.trim();

  if (!text.startsWith("{") || !text.endsWith("}")) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isTimeoutError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }

  return error.name === "TimeoutError" || error.name === "AbortError";
}

function extractProviderErrorMetadata(error: unknown): ProviderErrorMetadata {
  const metadata: ProviderErrorMetadata = {
    providerStatus: getProviderStatus(error),
  };

  if (!isRecord(error)) {
    return metadata;
  }

  for (const rawPayload of [error.error, error.body, error.message]) {
    const parsed = parseStructuredError(rawPayload);

    if (!parsed) {
      continue;
    }

    const inner = isRecord(parsed.error) ? parsed.error : parsed;
    const nestedStatus =
      normalizeHttpStatus(inner.code) ?? normalizeHttpStatus(inner.status);

    if (nestedStatus !== undefined) {
      metadata.providerStatus ??= nestedStatus;
    }

    if (metadata.providerCode === undefined && isSafeErrorCode(inner.status)) {
      metadata.providerCode = inner.status;
    }

    if (metadata.providerReason === undefined && Array.isArray(inner.details)) {
      for (const detail of inner.details) {
        if (isRecord(detail) && isSafeErrorCode(detail.reason)) {
          metadata.providerReason = detail.reason;
          break;
        }
      }
    }

    if (
      metadata.providerReason === undefined &&
      Array.isArray(inner.errors)
    ) {
      for (const item of inner.errors) {
        if (isRecord(item) && isSafeErrorCode(item.reason)) {
          metadata.providerReason = item.reason;
          break;
        }
      }
    }

    if (
      metadata.providerCode !== undefined &&
      metadata.providerReason !== undefined
    ) {
      break;
    }
  }

  if (metadata.providerCode === undefined) {
    metadata.providerCode =
      normalizeRpcStatusCode(error.status) ??
      normalizeRpcStatusCode(error.code);
  }

  if (
    metadata.providerReason === undefined &&
    isSafeErrorCode(error.reason)
  ) {
    metadata.providerReason = error.reason;
  }

  return metadata;
}

function getNetworkErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) {
    return undefined;
  }

  if (isRecord(error.cause) && isSafeErrorCode(error.cause.code)) {
    return error.cause.code;
  }

  return isSafeErrorCode(error.code) ? error.code : undefined;
}

function isNetworkFailure(
  error: unknown,
  networkErrorCode: string | undefined,
): boolean {
  if (networkErrorCode !== undefined) {
    return true;
  }

  if (!isRecord(error)) {
    return false;
  }

  return (
    error.name === "TypeError" &&
    typeof error.message === "string" &&
    /fetch failed/i.test(error.message)
  );
}

function mapAssistantProviderError(error: unknown): SafeAssistantError {
  if (error instanceof GeminiConfigurationError) {
    return {
      status: 503,
      message: ASSISTANT_UNAVAILABLE_MESSAGE,
      logReason: "missing Gemini configuration",
      category: "configuration_error",
    };
  }

  const metadata = extractProviderErrorMetadata(error);
  const providerStatus = metadata.providerStatus;
  const providerSignal = `${metadata.providerReason ?? ""} ${metadata.providerCode ?? ""}`;
  const providerDetails = {
    providerStatus,
    providerErrorCode: metadata.providerReason ?? metadata.providerCode,
  };

  if (
    providerStatus === 408 ||
    providerStatus === 504 ||
    isTimeoutError(error)
  ) {
    return {
      ...providerDetails,
      status: 504,
      message: ASSISTANT_TIMEOUT_MESSAGE,
      logReason:
        providerStatus !== undefined
          ? `provider status ${providerStatus}`
          : "request timeout",
      category: "timeout_error",
    };
  }

  if (
    providerStatus === 401 ||
    providerStatus === 403 ||
    /(?:API_KEY_INVALID|API_KEY_NOT_VALID|INVALID_API_KEY|PERMISSION_DENIED|UNAUTHENTICATED)/i.test(
      providerSignal,
    )
  ) {
    return {
      ...providerDetails,
      status: 502,
      message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
      logReason: "provider authentication failed",
      category: "provider_authentication_error",
    };
  }

  if (
    providerStatus === 429 ||
    /(?:RESOURCE_EXHAUSTED|RATE_LIMIT|QUOTA)/i.test(providerSignal)
  ) {
    return {
      ...providerDetails,
      status: 429,
      message: ASSISTANT_BUSY_MESSAGE,
      logReason: "provider quota or rate limit",
      category: "provider_quota_error",
    };
  }

  if (
    providerStatus === 404 ||
    /(?:MODEL[^ ]*NOT_FOUND|MODEL_NOT_FOUND|NOT_FOUND)/i.test(providerSignal)
  ) {
    return {
      ...providerDetails,
      status: 502,
      message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
      logReason: "provider model or resource not found",
      category: "provider_model_error",
    };
  }

  if (
    providerStatus === 503 ||
    /(?:UNAVAILABLE|OVERLOADED|SERVICE_UNAVAILABLE)/i.test(providerSignal)
  ) {
    return {
      ...providerDetails,
      status: 503,
      message: ASSISTANT_UNAVAILABLE_MESSAGE,
      logReason:
        providerStatus !== undefined
          ? `provider status ${providerStatus}`
          : "provider unavailable",
      category: "provider_unavailable_error",
    };
  }

  if (
    providerStatus === 400 ||
    providerStatus === 422 ||
    /(?:INVALID_ARGUMENT|FAILED_PRECONDITION|OUT_OF_RANGE)/i.test(
      providerSignal,
    )
  ) {
    return {
      ...providerDetails,
      status: 502,
      message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
      logReason: "provider rejected the request",
      category: "provider_invalid_request_error",
    };
  }

  if (providerStatus !== undefined && providerStatus >= 500) {
    return {
      ...providerDetails,
      status: 502,
      message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
      logReason: `provider status ${providerStatus}`,
      category: "provider_server_error",
    };
  }

  const networkErrorCode = getNetworkErrorCode(error);

  if (isNetworkFailure(error, networkErrorCode)) {
    return {
      ...providerDetails,
      networkErrorCode,
      status: 502,
      message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
      logReason: "provider network failure",
      category: "network_error",
    };
  }

  return {
    ...providerDetails,
    status: 502,
    message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
    logReason:
      providerStatus !== undefined
        ? `provider status ${providerStatus}`
        : "unknown provider error",
    category: "unknown_error",
  };
}

/**
 * Retries only confirmed transient provider capacity failures: HTTP 503 or
 * Google RPC status UNAVAILABLE. All other errors (authentication, quota,
 * model, request, timeout, network, configuration, and unknown errors) are
 * never retried.
 */
function isRetryableProviderError(error: unknown): boolean {
  if (
    error instanceof GeminiConfigurationError ||
    isTimeoutError(error) ||
    isNetworkFailure(error, getNetworkErrorCode(error))
  ) {
    return false;
  }

  const metadata = extractProviderErrorMetadata(error);
  const isConfirmedUnavailable =
    metadata.providerStatus === 503 ||
    metadata.providerCode === "UNAVAILABLE";

  if (!isConfirmedUnavailable) {
    return false;
  }

  return (
    mapAssistantProviderError(error).category ===
    "provider_unavailable_error"
  );
}

function logAssistantRetry(
  context: AssistantRequestContext,
  retry: { attempt: number; nextAttempt: number; delayMs: number },
  error: SafeAssistantError,
): void {
  console.warn(
    `[ai] ${JSON.stringify({
      event: "ai_grocery_assistant_retry",
      requestId: context.requestId,
      model: context.model ?? null,
      attempt: retry.nextAttempt,
      previousAttempt: retry.attempt,
      maxAttempts: AI_ASSISTANT_MAX_ATTEMPTS,
      category: error.category,
      providerStatus: error.providerStatus ?? null,
      providerErrorCode: error.providerErrorCode ?? null,
      delayMs: retry.delayMs,
      reason: "retrying transient provider unavailability",
    })}`,
  );
}

function logAssistantFailure(
  context: AssistantRequestContext,
  error: SafeAssistantError,
): void {
  const entry: Record<string, unknown> = {
    event: "ai_grocery_assistant_failure",
    requestId: context.requestId,
    category: error.category,
    httpStatus: error.status,
    providerStatus: error.providerStatus ?? null,
    providerErrorCode: error.providerErrorCode ?? null,
    model: context.model ?? null,
  };

  if (error.networkErrorCode !== undefined) {
    entry.networkErrorCode = error.networkErrorCode;
  }

  entry.reason = error.logReason;
  console.error(`[ai] ${JSON.stringify(entry)}`);
}

function sendSafeError(
  response: Response,
  error: SafeAssistantError,
  context: AssistantRequestContext,
): void {
  logAssistantFailure(context, error);
  response.status(error.status).json({
    status: "error",
    message: error.message,
  });
}

/**
 * Builds the Gemma 4 request using only features documented for
 * gemma-4-26b-a4b-it on the Gemini Developer API:
 * - native system instructions via `systemInstruction`
 * - Gemma 4 standardized sampling values
 * - `thinkingLevel: MINIMAL` to disable thinking for structured JSON output
 * Structured-output MIME/schema fields are intentionally omitted because the
 * official structured-output model support table does not list Gemma models.
 */
export function buildGroceryAssistantGenerateContentRequest(
  model: string,
  systemInstruction: string,
  contents: string,
  abortSignal: AbortSignal,
): GenerateContentParameters {
  return {
    model,
    contents,
    config: {
      systemInstruction,
      temperature: AI_ASSISTANT_TEMPERATURE,
      topP: AI_ASSISTANT_TOP_P,
      topK: AI_ASSISTANT_TOP_K,
      maxOutputTokens: AI_ASSISTANT_MAX_OUTPUT_TOKENS,
      thinkingConfig: {
        thinkingLevel: ThinkingLevel.MINIMAL,
      },
      abortSignal,
    },
  };
}

const defaultDependencies: GroceryAssistantDependencies = {
  isConfigured: isGeminiConfigured,
  getModel: getGeminiModel,
  fetchCatalogue: fetchGroceryCatalogue,
  async generateContent({ model, systemInstruction, contents }) {
    const client = getGeminiClient();
    const response = await client.models.generateContent(
      buildGroceryAssistantGenerateContentRequest(
        model,
        systemInstruction,
        contents,
        // A fresh timeout signal is created for every attempt, so retries
        // never share or extend an earlier attempt's abort deadline.
        AbortSignal.timeout(AI_ASSISTANT_REQUEST_TIMEOUT_MS),
      ),
    );

    return typeof response.text === "string" ? response.text : "";
  },
};

export function createGroceryAssistantHandler(
  dependencies: GroceryAssistantDependencies = defaultDependencies,
): RequestHandler {
  return async (request, response, next) => {
    const requestId = resolveRequestId(request);
    const context: AssistantRequestContext = { requestId };

    response.setHeader("X-Request-Id", requestId);

    let input;

    try {
      input = parseGroceryAssistantInput(request.body);
    } catch (error) {
      next(error);
      return;
    }

    if (!dependencies.isConfigured()) {
      logAssistantFailure(context, {
        status: 503,
        message: ASSISTANT_UNAVAILABLE_MESSAGE,
        logReason: "missing Gemini configuration",
        category: "configuration_error",
      });
      response.status(503).json({
        status: "error",
        message: ASSISTANT_UNAVAILABLE_MESSAGE,
      });
      return;
    }

    let catalogue: GroceryCatalogue;

    try {
      catalogue = await dependencies.fetchCatalogue(input.message);
    } catch (error) {
      next(mapMongoError(error));
      return;
    }

    let rawOutput: string;

    try {
      const model = dependencies.getModel();
      context.model = model;
      const prompt = buildGroceryAssistantPrompt(input.message, catalogue);
      rawOutput = await runWithBoundedRetry(
        () =>
          dependencies.generateContent({
            model,
            systemInstruction: prompt.systemInstruction,
            contents: prompt.contents,
          }),
        {
          shouldRetry: isRetryableProviderError,
          sleep: dependencies.retrySleep,
          onRetry: ({ attempt, nextAttempt, delayMs, error }) => {
            logAssistantRetry(
              context,
              { attempt, nextAttempt, delayMs },
              mapAssistantProviderError(error),
            );
          },
        },
      );
    } catch (error) {
      sendSafeError(response, mapAssistantProviderError(error), context);
      return;
    }

    let parsedOutput;

    try {
      parsedOutput = parseGroceryAssistantOutput(rawOutput);
    } catch (error) {
      sendSafeError(
        response,
        {
          status: 502,
          message: ASSISTANT_INVALID_OUTPUT_MESSAGE,
          logReason:
            error instanceof GroceryAssistantOutputError
              ? "invalid structured output"
              : "output parse failure",
          category: "invalid_model_output",
        },
        context,
      );
      return;
    }

    const recommendedProducts = resolveRecommendedProducts(
      catalogue,
      parsedOutput.recommendedProductIds,
    );

    response.status(200).json({
      status: "success",
      data: {
        message: parsedOutput.message,
        needsClarification: parsedOutput.needsClarification,
        recommendedProducts,
      },
    });
  };
}

export const groceryAssistantHandler: RequestHandler =
  createGroceryAssistantHandler();
