import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";

import { ThinkingLevel } from "@google/genai";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";

import { app } from "../src/app.js";
import {
  buildGroceryAssistantGenerateContentRequest,
  createGroceryAssistantHandler,
  type GroceryAssistantDependencies,
} from "../src/controllers/ai-grocery-assistant.controller.js";
import { GeminiConfigurationError } from "../src/config/gemini.js";
import {
  AI_ASSISTANT_MAX_OUTPUT_TOKENS,
  AI_ASSISTANT_TEMPERATURE,
  AI_ASSISTANT_TOP_K,
  AI_ASSISTANT_TOP_P,
  buildGroceryAssistantPrompt,
  type GroceryCatalogue,
} from "../src/lib/grocery-assistant.js";
import {
  AI_ASSISTANT_MAX_ATTEMPTS,
  AI_ASSISTANT_RETRY_DELAY_MS,
  runWithBoundedRetry,
} from "../src/lib/provider-retry.js";
import { requireRoles } from "../src/middlewares/auth.middleware.js";
import { HttpError } from "../src/utils/http-error.js";

const VALID_MESSAGE = "Suggest groceries for a weekly meal plan";
const TEST_MODEL = "configured-test-gemma-model";

const MILK_ID = "64b000000000000000000001";
const BREAD_ID = "64b000000000000000000002";
const OUT_OF_STOCK_ID = "64b000000000000000000003";
const UNKNOWN_ID = "64b000000000000000000099";
const CATEGORY_ID = "64b000000000000000000010";
const STORE_ID = "64b000000000000000000020";

const UNAVAILABLE_MESSAGE =
  "The AI grocery assistant is temporarily unavailable. Please try again later.";
const BUSY_MESSAGE =
  "The AI grocery assistant is receiving too many requests right now. Please try again shortly.";
const TIMEOUT_MESSAGE =
  "The AI grocery assistant took too long to respond. Please try again.";
const INVALID_OUTPUT_MESSAGE =
  "The AI grocery assistant returned an invalid response. Please try again.";
const PROVIDER_ERROR_MESSAGE =
  "The AI grocery assistant is currently unavailable. Please try again later.";

const sampleCatalogue: GroceryCatalogue = {
  products: [
    {
      id: MILK_ID,
      productName: "Fresh Milk",
      description: "Chilled dairy milk.",
      imageUrl: "https://example.com/milk.jpg",
      categoryId: CATEGORY_ID,
      categoryName: "Dairy",
      storeId: STORE_ID,
      storeName: "Green Valley Store",
      regularPrice: 120,
      discountedPrice: 100,
      price: 100,
      unit: "1 L",
      stockQuantity: 12,
      availability: "in_stock",
    },
    {
      id: BREAD_ID,
      productName: "Whole Wheat Bread",
      description: "Sliced whole wheat loaf.",
      imageUrl: "https://example.com/bread.jpg",
      categoryId: CATEGORY_ID,
      categoryName: "Bakery",
      storeId: STORE_ID,
      storeName: "Green Valley Store",
      regularPrice: 60,
      discountedPrice: null,
      price: 60,
      unit: "500 g",
      stockQuantity: 4,
      availability: "in_stock",
    },
    // Defensive fixture: the catalogue fetch filters out-of-stock products,
    // and the response resolver must also reject one if it is ever present.
    {
      id: OUT_OF_STOCK_ID,
      productName: "Sold Out Cheese",
      description: "Temporarily unavailable cheese.",
      imageUrl: "https://example.com/cheese.jpg",
      categoryId: CATEGORY_ID,
      categoryName: "Dairy",
      storeId: STORE_ID,
      storeName: "Green Valley Store",
      regularPrice: 200,
      discountedPrice: null,
      price: 200,
      unit: "250 g",
      stockQuantity: 0,
      availability: "out_of_stock",
    },
  ],
};

interface ApiResult {
  status: number;
  body: any;
  text: string;
  headers: Headers;
}

interface MockDependencyOptions {
  configured?: boolean;
  model?: string;
  catalogue?: GroceryCatalogue;
  retrySleep?: (delayMs: number) => Promise<void>;
  generateContent?: (request: {
    model: string;
    systemInstruction: string;
    contents: string;
  }) => Promise<string>;
}

async function withTestServer<T>(
  appInstance: Express,
  callback: (url: string) => Promise<T>,
): Promise<T> {
  const server = appInstance.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  assert.ok(address && typeof address === "object");

  const url = `http://127.0.0.1:${address.port}/api/ai/grocery-assistant`;

  try {
    return await callback(url);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
      server.closeAllConnections?.();
    });
  }
}

async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<ApiResult> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsedBody: any = null;

  try {
    parsedBody = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    parsedBody = null;
  }

  return {
    status: response.status,
    body: parsedBody,
    text,
    headers: response.headers,
  };
}

function createTestApp(
  dependencies: GroceryAssistantDependencies,
  role: "NORMAL_USER" | "ADMIN" | "STORE_MANAGER" = "NORMAL_USER",
): Express {
  const testApp = express();
  const fakeAuthenticatedUser: RequestHandler = (_request, response, next) => {
    response.locals.user = {
      id: "test-user-id",
      role,
      isActive: true,
    };
    next();
  };

  testApp.disable("x-powered-by");
  testApp.use(express.json());
  testApp.post(
    "/api/ai/grocery-assistant",
    fakeAuthenticatedUser,
    requireRoles("NORMAL_USER"),
    createGroceryAssistantHandler(dependencies),
  );
  testApp.use(
    (
      error: unknown,
      _request: Request,
      response: Response,
      _next: NextFunction,
    ) => {
      if (error instanceof HttpError) {
        response.status(error.status).json({
          status: "error",
          message: error.message,
        });
        return;
      }

      response.status(500).json({
        status: "error",
        message: "Internal server error.",
      });
    },
  );

  return testApp;
}

function createMockDependencies(options: MockDependencyOptions = {}) {
  const calls: {
    fetchCatalogue: string[];
    generateContent: Array<{
      model: string;
      systemInstruction: string;
      contents: string;
    }>;
  } = {
    fetchCatalogue: [],
    generateContent: [],
  };

  const dependencies: GroceryAssistantDependencies = {
    isConfigured: () => options.configured ?? true,
    getModel: () => options.model ?? TEST_MODEL,
    retrySleep: options.retrySleep,
    fetchCatalogue: async (message) => {
      calls.fetchCatalogue.push(message);
      return options.catalogue ?? sampleCatalogue;
    },
    generateContent: async (request) => {
      calls.generateContent.push(request);

      if (options.generateContent) {
        return options.generateContent(request);
      }

      return JSON.stringify({
        message: "Here are some useful grocery suggestions.",
        needsClarification: false,
        recommendedProductIds: [MILK_ID],
      });
    },
  };

  return { dependencies, calls };
}

class MockProviderError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface FailureLogEntry {
  event: string;
  requestId: string;
  category: string;
  httpStatus: number;
  providerStatus: number | null;
  providerErrorCode: string | null;
  networkErrorCode?: string;
  model: string | null;
  reason: string;
}

function parseFailureLogs(logs: string[]): FailureLogEntry[] {
  return logs
    .filter((line) => line.startsWith("[ai] {"))
    .map((line) => JSON.parse(line.slice("[ai] ".length)) as FailureLogEntry);
}

async function captureConsoleErrors<T>(
  callback: () => Promise<T>,
): Promise<{ result: T; logs: string[] }> {
  const { result, errors } = await captureConsoleOutput(callback);
  return { result, logs: errors };
}

async function captureConsoleOutput<T>(
  callback: () => Promise<T>,
): Promise<{ result: T; errors: string[]; warnings: string[] }> {
  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;
  const errors: string[] = [];
  const warnings: string[] = [];

  console.error = (...args: unknown[]) => {
    errors.push(args.map((arg) => String(arg)).join(" "));
  };
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(" "));
  };

  try {
    return { result: await callback(), errors, warnings };
  } finally {
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
  }
}

function parseAiLogs<T>(logs: string[]): T[] {
  return logs
    .filter((line) => line.startsWith("[ai] {"))
    .map((line) => JSON.parse(line.slice("[ai] ".length)) as T);
}

test("POST /api/ai/grocery-assistant requires authentication", async () => {
  await withTestServer(app, async (url) => {
    const result = await postJson(url, { message: VALID_MESSAGE });

    assert.equal(result.status, 401);
    assert.deepEqual(result.body, {
      status: "error",
      message: "Authentication is required.",
    });
  });
});

test("POST /api/ai/grocery-assistant allows only NORMAL_USER accounts", async () => {
  for (const role of ["ADMIN", "STORE_MANAGER"] as const) {
    const { dependencies, calls } = createMockDependencies();

    await withTestServer(createTestApp(dependencies, role), async (url) => {
      const result = await postJson(url, { message: VALID_MESSAGE });

      assert.equal(result.status, 403, `${role} should be rejected`);
      assert.deepEqual(result.body, {
        status: "error",
        message: "Insufficient permissions for this operation.",
      });
    });

    assert.equal(calls.fetchCatalogue.length, 0);
    assert.equal(calls.generateContent.length, 0);
  }
});

test("validates the request message and rejects invalid input without calling AI", async () => {
  const { dependencies, calls } = createMockDependencies();
  const cases: Array<{ label: string; body: unknown; expected: string }> = [
    {
      label: "non-object body",
      body: ["milk"],
      expected: "Request body must be a JSON object.",
    },
    {
      label: "missing message",
      body: {},
      expected: "message is required.",
    },
    {
      label: "non-string message",
      body: { message: 123 },
      expected: "message must be a string.",
    },
    {
      label: "blank message",
      body: { message: "   " },
      expected: "message cannot be empty.",
    },
    {
      label: "overlong message",
      body: { message: "a".repeat(1001) },
      expected: "message must be at most 1000 characters.",
    },
    {
      label: "unexpected field",
      body: { message: "milk", role: "ADMIN" },
      expected: "Unexpected field(s) in request body: role.",
    },
  ];

  await withTestServer(createTestApp(dependencies), async (url) => {
    for (const item of cases) {
      const result = await postJson(url, item.body);

      assert.equal(result.status, 400, item.label);
      assert.deepEqual(
        result.body,
        { status: "error", message: item.expected },
        item.label,
      );
    }
  });

  assert.equal(calls.fetchCatalogue.length, 0);
  assert.equal(calls.generateContent.length, 0);
});

test("returns validated recommendations with authoritative catalogue details", async () => {
  const modelOutput = JSON.stringify({
    message: "Fresh milk and whole wheat bread are useful staples for the week.",
    needsClarification: false,
    recommendedProductIds: [
      MILK_ID,
      UNKNOWN_ID,
      OUT_OF_STOCK_ID,
      BREAD_ID,
      MILK_ID,
    ],
    recommendedProducts: [
      {
        id: MILK_ID,
        price: 1,
        unit: "fake unit",
        availability: "out_of_stock",
      },
    ],
  });
  const { dependencies, calls } = createMockDependencies({
    generateContent: async () => modelOutput,
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    const result = await postJson(url, { message: `  ${VALID_MESSAGE}  ` });

    assert.equal(result.status, 200);
    assert.equal(result.body.status, "success");
    assert.equal(
      result.body.data.message,
      "Fresh milk and whole wheat bread are useful staples for the week.",
    );
    assert.equal(result.body.data.needsClarification, false);
    assert.deepEqual(
      result.body.data.recommendedProducts.map((product: any) => product.id),
      [MILK_ID, BREAD_ID],
    );
    assert.deepEqual(
      result.body.data.recommendedProducts[0],
      sampleCatalogue.products[0],
    );
    assert.deepEqual(
      result.body.data.recommendedProducts[1],
      sampleCatalogue.products[1],
    );
  });

  assert.equal(calls.fetchCatalogue.length, 1);
  assert.equal(calls.fetchCatalogue[0], VALID_MESSAGE);
  assert.equal(calls.generateContent.length, 1);
  const generateCall = calls.generateContent[0];
  assert.ok(generateCall);
  assert.equal(generateCall.model, TEST_MODEL);
  assert.ok(
    generateCall.systemInstruction.includes("untrusted data"),
    "system instruction should mark user and catalogue data as untrusted",
  );
  assert.ok(
    generateCall.systemInstruction.includes(
      '{"message":"concise helpful reply as plain text"',
    ),
    "system instruction should describe the required JSON object",
  );
  assert.equal(
    generateCall.systemInstruction.includes(VALID_MESSAGE),
    false,
    "user message should stay in the user contents, not the system instruction",
  );
  assert.ok(generateCall.contents.includes(JSON.stringify(VALID_MESSAGE)));
  assert.ok(generateCall.contents.includes(MILK_ID));
  assert.equal(
    generateCall.contents.includes("untrusted data"),
    false,
    "policy instructions should stay in the system instruction",
  );
});

test("builds the documented Gemma 4 generateContent request shape", () => {
  const controller = new AbortController();
  const prompt = buildGroceryAssistantPrompt(VALID_MESSAGE, sampleCatalogue);
  const request = buildGroceryAssistantGenerateContentRequest(
    "gemma-4-26b-a4b-it",
    prompt.systemInstruction,
    prompt.contents,
    controller.signal,
  );

  assert.equal(request.model, "gemma-4-26b-a4b-it");
  assert.equal(request.contents, prompt.contents);
  assert.ok(request.config);
  assert.equal(request.config.systemInstruction, prompt.systemInstruction);
  assert.equal(request.config.temperature, AI_ASSISTANT_TEMPERATURE);
  assert.equal(request.config.temperature, 1.0);
  assert.equal(request.config.topP, AI_ASSISTANT_TOP_P);
  assert.equal(request.config.topP, 0.95);
  assert.equal(request.config.topK, AI_ASSISTANT_TOP_K);
  assert.equal(request.config.topK, 64);
  assert.equal(
    request.config.maxOutputTokens,
    AI_ASSISTANT_MAX_OUTPUT_TOKENS,
  );
  assert.equal(request.config.thinkingConfig?.thinkingLevel, ThinkingLevel.MINIMAL);
  assert.equal(request.config.abortSignal, controller.signal);
  assert.equal("responseMimeType" in request.config, false);
  assert.equal("responseSchema" in request.config, false);
  assert.equal("responseJsonSchema" in request.config, false);
});

test("drops unknown and out-of-stock IDs and can return an empty recommendation list", async () => {
  const modelOutput = JSON.stringify({
    message:
      "I could not match those exact items to available products. Could you tell me which alternatives you prefer?",
    needsClarification: true,
    recommendedProductIds: [UNKNOWN_ID, OUT_OF_STOCK_ID],
  });
  const { dependencies } = createMockDependencies({
    generateContent: async () => modelOutput,
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    const result = await postJson(url, { message: VALID_MESSAGE });

    assert.equal(result.status, 200);
    assert.equal(result.body.status, "success");
    assert.equal(result.body.data.needsClarification, true);
    assert.deepEqual(result.body.data.recommendedProducts, []);
  });
});

test("accepts fenced JSON and returns a clarification response", async () => {
  const modelOutput = `\`\`\`json\n${JSON.stringify({
    message: "Which dietary preferences or budget should I consider?",
    needsClarification: true,
    recommendedProductIds: [],
  })}\n\`\`\``;
  const { dependencies } = createMockDependencies({
    generateContent: async () => modelOutput,
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    const result = await postJson(url, { message: VALID_MESSAGE });

    assert.equal(result.status, 200);
    assert.equal(result.body.status, "success");
    assert.equal(result.body.data.message, "Which dietary preferences or budget should I consider?");
    assert.equal(result.body.data.needsClarification, true);
    assert.deepEqual(result.body.data.recommendedProducts, []);
  });
});

test("returns 503 without querying when Gemini is not configured", async () => {
  const { dependencies, calls } = createMockDependencies({
    configured: false,
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    const result = await postJson(url, { message: VALID_MESSAGE });

    assert.equal(result.status, 503);
    assert.deepEqual(result.body, {
      status: "error",
      message: UNAVAILABLE_MESSAGE,
    });
  });

  assert.equal(calls.fetchCatalogue.length, 0);
  assert.equal(calls.generateContent.length, 0);
});

test("rejects malformed model output without leaking it", async () => {
  const sentinel = "RAW_MODEL_SENTINEL";
  const malformedOutputs: Array<{ label: string; output: string }> = [
    {
      label: "non-JSON text",
      output: `${sentinel} not valid JSON`,
    },
    {
      label: "empty output",
      output: "   ",
    },
    {
      label: "truncated JSON",
      output: `{"message":"${sentinel}"`,
    },
    {
      label: "non-object JSON",
      output: JSON.stringify([sentinel]),
    },
    {
      label: "blank message",
      output: JSON.stringify({
        message: "   ",
        needsClarification: false,
        recommendedProductIds: [],
        extra: sentinel,
      }),
    },
    {
      label: "non-boolean clarification",
      output: JSON.stringify({
        message: sentinel,
        needsClarification: "no",
        recommendedProductIds: [],
      }),
    },
    {
      label: "missing recommendations",
      output: JSON.stringify({
        message: sentinel,
        needsClarification: false,
      }),
    },
    {
      label: "non-string product ID",
      output: JSON.stringify({
        message: sentinel,
        needsClarification: false,
        recommendedProductIds: [42],
      }),
    },
  ];
  const queuedOutputs = malformedOutputs.map((item) => item.output);
  const { dependencies, calls } = createMockDependencies({
    generateContent: async () => {
      const output = queuedOutputs.shift();
      if (output === undefined) {
        throw new Error("No malformed output queued.");
      }
      return output;
    },
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    for (const item of malformedOutputs) {
      const result = await postJson(url, { message: VALID_MESSAGE });

      assert.equal(result.status, 502, item.label);
      assert.deepEqual(
        result.body,
        { status: "error", message: INVALID_OUTPUT_MESSAGE },
        item.label,
      );
      assert.equal(result.text.includes(sentinel), false, item.label);
    }
  });

  assert.equal(calls.fetchCatalogue.length, malformedOutputs.length);
  assert.equal(calls.generateContent.length, malformedOutputs.length);
  assert.equal(queuedOutputs.length, 0);
});

test("maps provider quota, timeout, unavailability and unknown errors safely", async () => {
  const providerCases: Array<{
    label: string;
    error: Error | GeminiConfigurationError;
    status: number;
    message: string;
    rawDetail: string;
    attempts: number;
  }> = [
    {
      label: "missing runtime configuration",
      error: new GeminiConfigurationError(
        "Gemini AI is not configured. Set GEMINI_API_KEY on the server.",
      ),
      status: 503,
      message: UNAVAILABLE_MESSAGE,
      rawDetail: "GEMINI_API_KEY",
      attempts: 1,
    },
    {
      label: "provider 503",
      error: new MockProviderError("RAW_PROVIDER_503_DETAIL", 503),
      status: 503,
      message: UNAVAILABLE_MESSAGE,
      rawDetail: "RAW_PROVIDER_503_DETAIL",
      attempts: 2,
    },
    {
      label: "provider 429",
      error: new MockProviderError("RAW_PROVIDER_429_DETAIL", 429),
      status: 429,
      message: BUSY_MESSAGE,
      rawDetail: "RAW_PROVIDER_429_DETAIL",
      attempts: 1,
    },
    {
      label: "timeout",
      error: Object.assign(new Error("RAW_TIMEOUT_DETAIL"), {
        name: "TimeoutError",
      }),
      status: 504,
      message: TIMEOUT_MESSAGE,
      rawDetail: "RAW_TIMEOUT_DETAIL",
      attempts: 1,
    },
    {
      label: "other provider status",
      error: new MockProviderError("RAW_PROVIDER_500_DETAIL", 500),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      rawDetail: "RAW_PROVIDER_500_DETAIL",
      attempts: 1,
    },
    {
      label: "unknown provider error",
      error: new Error("RAW_UNKNOWN_PROVIDER_DETAIL"),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      rawDetail: "RAW_UNKNOWN_PROVIDER_DETAIL",
      attempts: 1,
    },
  ];
  const queuedErrors = providerCases.flatMap((item) =>
    Array.from({ length: item.attempts }, () => item.error),
  );
  const { dependencies, calls } = createMockDependencies({
    retrySleep: async () => {},
    generateContent: async () => {
      const error = queuedErrors.shift();
      if (!error) {
        throw new Error("No provider error queued.");
      }
      throw error;
    },
  });

  await withTestServer(createTestApp(dependencies), async (url) => {
    for (const item of providerCases) {
      const result = await postJson(url, { message: VALID_MESSAGE });

      assert.equal(result.status, item.status, item.label);
      assert.deepEqual(
        result.body,
        { status: "error", message: item.message },
        item.label,
      );
      assert.equal(
        result.text.includes(item.rawDetail),
        false,
        item.label,
      );
    }
  });

  assert.equal(calls.fetchCatalogue.length, providerCases.length);
  assert.equal(
    calls.generateContent.length,
    providerCases.reduce((total, item) => total + item.attempts, 0),
  );
  assert.equal(queuedErrors.length, 0);
});

test("logs safe provider diagnostics with category, HTTP status, provider code and correlation ID", async () => {
  const rawProviderSentinel = "RAW_PROVIDER_SENTINEL_NEVER_LOG";
  const userMessageSentinel = "PRIVATE_USER_MESSAGE_SENTINEL";
  const fakeKeySentinel = "AIzaFAKE_KEY_SENTINEL_NEVER_LOG";

  const networkError = Object.assign(new TypeError("fetch failed"), {
    cause: { code: "ECONNREFUSED" },
  });

  const providerCases: Array<{
    label: string;
    error: Error | GeminiConfigurationError;
    expectedAttempts: number;
    expectedCategory: string;
    expectedHttpStatus: number;
    expectedProviderStatus: number | null;
    expectedProviderCode: string | null;
    expectedNetworkCode?: string;
    expectedResponseMessage: string;
  }> = [
    {
      label: "provider 503 high demand",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 503,
            message: `This model is currently experiencing high demand ${rawProviderSentinel} ${fakeKeySentinel}`,
            status: "UNAVAILABLE",
          },
        }),
        503,
      ),
      expectedAttempts: 2,
      expectedCategory: "provider_unavailable_error",
      expectedHttpStatus: 503,
      expectedProviderStatus: 503,
      expectedProviderCode: "UNAVAILABLE",
      expectedResponseMessage: UNAVAILABLE_MESSAGE,
    },
    {
      label: "invalid API key",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 400,
            message: `API key not valid ${rawProviderSentinel} ${fakeKeySentinel}`,
            status: "INVALID_ARGUMENT",
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                reason: "API_KEY_INVALID",
                domain: "googleapis.com",
              },
            ],
          },
        }),
        400,
      ),
      expectedAttempts: 1,
      expectedCategory: "provider_authentication_error",
      expectedHttpStatus: 502,
      expectedProviderStatus: 400,
      expectedProviderCode: "API_KEY_INVALID",
      expectedResponseMessage: PROVIDER_ERROR_MESSAGE,
    },
    {
      label: "quota exhausted",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 429,
            message: `Quota exceeded ${rawProviderSentinel}`,
            status: "RESOURCE_EXHAUSTED",
          },
        }),
        429,
      ),
      expectedAttempts: 1,
      expectedCategory: "provider_quota_error",
      expectedHttpStatus: 429,
      expectedProviderStatus: 429,
      expectedProviderCode: "RESOURCE_EXHAUSTED",
      expectedResponseMessage: BUSY_MESSAGE,
    },
    {
      label: "model not found",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 404,
            message: `models/missing is not found ${rawProviderSentinel}`,
            status: "NOT_FOUND",
          },
        }),
        404,
      ),
      expectedAttempts: 1,
      expectedCategory: "provider_model_error",
      expectedHttpStatus: 502,
      expectedProviderStatus: 404,
      expectedProviderCode: "NOT_FOUND",
      expectedResponseMessage: PROVIDER_ERROR_MESSAGE,
    },
    {
      label: "network failure",
      error: networkError,
      expectedAttempts: 1,
      expectedCategory: "network_error",
      expectedHttpStatus: 502,
      expectedProviderStatus: null,
      expectedProviderCode: null,
      expectedNetworkCode: "ECONNREFUSED",
      expectedResponseMessage: PROVIDER_ERROR_MESSAGE,
    },
  ];

  const queuedErrors = providerCases.flatMap((item) =>
    Array.from({ length: item.expectedAttempts }, () => item.error),
  );
  const { dependencies } = createMockDependencies({
    retrySleep: async () => {},
    generateContent: async () => {
      const error = queuedErrors.shift();
      if (!error) {
        throw new Error("No provider error queued.");
      }
      throw error;
    },
  });

  const responseRequestIds: string[] = [];
  const requestHeaders: Array<Record<string, string>> = [
    { "x-request-id": "req-provider-503-0001" },
    { "x-request-id": "invalid request id" },
    {},
    {},
    {},
  ];

  const {
    errors: logs,
    warnings,
  } = await captureConsoleOutput(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      for (const [index, item] of providerCases.entries()) {
        const result = await postJson(
          url,
          { message: `${userMessageSentinel}: ${VALID_MESSAGE}` },
          requestHeaders[index] ?? {},
        );

        assert.equal(result.status, item.expectedHttpStatus, item.label);
        assert.equal(result.body.message, item.expectedResponseMessage, item.label);
        assert.equal(result.text.includes(rawProviderSentinel), false, item.label);
        assert.equal(result.text.includes(fakeKeySentinel), false, item.label);

        const requestId = result.headers.get("x-request-id");
        assert.ok(requestId, item.label);

        if (index === 0) {
          assert.equal(requestId, "req-provider-503-0001", item.label);
        } else {
          assert.match(requestId, /^[0-9a-f-]{36}$/i, item.label);
          assert.notEqual(requestId, "invalid request id", item.label);
        }

        responseRequestIds.push(requestId);
      }
    });

    return undefined;
  });

  const failureLogs = parseFailureLogs(logs);
  assert.equal(failureLogs.length, providerCases.length, logs.join("\n"));

  providerCases.forEach((item, index) => {
    const entry = failureLogs[index];
    assert.ok(entry, item.label);
    assert.equal(entry.event, "ai_grocery_assistant_failure", item.label);
    assert.equal(entry.category, item.expectedCategory, item.label);
    assert.equal(entry.httpStatus, item.expectedHttpStatus, item.label);
    assert.equal(entry.providerStatus, item.expectedProviderStatus, item.label);
    assert.equal(entry.providerErrorCode, item.expectedProviderCode, item.label);
    assert.equal(entry.model, TEST_MODEL, item.label);
    assert.equal(entry.requestId, responseRequestIds[index], item.label);

    if (item.expectedNetworkCode !== undefined) {
      assert.equal(entry.networkErrorCode, item.expectedNetworkCode, item.label);
    }
  });

  assert.notEqual(failureLogs[1]?.requestId, failureLogs[0]?.requestId);

  for (const line of [...logs, ...warnings]) {
    assert.equal(line.includes(rawProviderSentinel), false);
    assert.equal(line.includes(userMessageSentinel), false);
    assert.equal(line.includes(fakeKeySentinel), false);
    assert.equal(line.includes("AIza"), false);
  }
});

test("logs missing Gemini configuration with a safe diagnostic and correlation ID", async () => {
  const { dependencies } = createMockDependencies({ configured: false });

  const { logs } = await captureConsoleErrors(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      const result = await postJson(
        url,
        { message: VALID_MESSAGE },
        { "x-request-id": "req-config-503-0001" },
      );

      assert.equal(result.status, 503);
      assert.deepEqual(result.body, {
        status: "error",
        message: UNAVAILABLE_MESSAGE,
      });
      assert.equal(result.headers.get("x-request-id"), "req-config-503-0001");
    });

    return undefined;
  });

  const failureLogs = parseFailureLogs(logs);
  assert.equal(failureLogs.length, 1, logs.join("\n"));

  const entry = failureLogs[0];
  assert.ok(entry);
  assert.equal(entry.event, "ai_grocery_assistant_failure");
  assert.equal(entry.requestId, "req-config-503-0001");
  assert.equal(entry.category, "configuration_error");
  assert.equal(entry.httpStatus, 503);
  assert.equal(entry.providerStatus, null);
  assert.equal(entry.providerErrorCode, null);
  assert.equal(entry.model, null);
});

test("retries once after HTTP 503 and returns the successful second-attempt response", async () => {
  let attempt = 0;
  const sleeps: number[] = [];
  const successfulOutput = JSON.stringify({
    message: "Fresh milk is a useful staple for the week.",
    needsClarification: false,
    recommendedProductIds: [MILK_ID],
  });
  const { dependencies, calls } = createMockDependencies({
    retrySleep: async (delayMs) => {
      sleeps.push(delayMs);
    },
    generateContent: async () => {
      attempt += 1;

      if (attempt === 1) {
        throw new MockProviderError("RAW_PROVIDER_503_DETAIL", 503);
      }

      return successfulOutput;
    },
  });

  const { errors, warnings } = await captureConsoleOutput(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      const result = await postJson(
        url,
        { message: VALID_MESSAGE },
        { "x-request-id": "req-retry-503-0001" },
      );

      assert.equal(result.status, 200);
      assert.equal(result.headers.get("x-request-id"), "req-retry-503-0001");
      assert.equal(result.body.status, "success");
      assert.equal(
        result.body.data.message,
        "Fresh milk is a useful staple for the week.",
      );
      assert.equal(result.body.data.needsClarification, false);
      assert.deepEqual(
        result.body.data.recommendedProducts.map((product: any) => product.id),
        [MILK_ID],
      );
      assert.deepEqual(
        result.body.data.recommendedProducts[0],
        sampleCatalogue.products[0],
      );
      assert.equal(result.text.includes("RAW_PROVIDER_503_DETAIL"), false);
    });

    return undefined;
  });

  assert.equal(calls.generateContent.length, 2);
  assert.deepEqual(sleeps, [AI_ASSISTANT_RETRY_DELAY_MS]);
  assert.equal(errors.length, 0, errors.join("\n"));

  const retryLogs = parseAiLogs<Record<string, unknown>>(warnings);
  assert.equal(retryLogs.length, 1, warnings.join("\n"));
  const retryLog = retryLogs[0];
  assert.ok(retryLog);
  assert.equal(retryLog.event, "ai_grocery_assistant_retry");
  assert.equal(retryLog.requestId, "req-retry-503-0001");
  assert.equal(retryLog.model, TEST_MODEL);
  assert.equal(retryLog.attempt, 2);
  assert.equal(retryLog.previousAttempt, 1);
  assert.equal(retryLog.category, "provider_unavailable_error");
  assert.equal(retryLog.providerStatus, 503);
  assert.equal(retryLog.delayMs, AI_ASSISTANT_RETRY_DELAY_MS);
});

test("retries once after Google RPC UNAVAILABLE and returns success", async () => {
  let attempt = 0;
  const sleeps: number[] = [];
  const rpcUnavailable = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          message: "RAW_RPC_UNAVAILABLE_DETAIL",
          status: "UNAVAILABLE",
        },
      }),
    ),
    { name: "ApiError" },
  );
  const { dependencies, calls } = createMockDependencies({
    retrySleep: async (delayMs) => {
      sleeps.push(delayMs);
    },
    generateContent: async () => {
      attempt += 1;

      if (attempt === 1) {
        throw rpcUnavailable;
      }

      return JSON.stringify({
        message: "Whole wheat bread is a good staple.",
        needsClarification: false,
        recommendedProductIds: [BREAD_ID],
      });
    },
  });

  const { errors, warnings } = await captureConsoleOutput(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      const result = await postJson(
        url,
        { message: VALID_MESSAGE },
        { "x-request-id": "req-retry-rpc-0001" },
      );

      assert.equal(result.status, 200);
      assert.equal(result.headers.get("x-request-id"), "req-retry-rpc-0001");
      assert.equal(result.body.status, "success");
      assert.deepEqual(
        result.body.data.recommendedProducts.map((product: any) => product.id),
        [BREAD_ID],
      );
      assert.equal(result.text.includes("RAW_RPC_UNAVAILABLE_DETAIL"), false);
    });

    return undefined;
  });

  assert.equal(calls.generateContent.length, 2);
  assert.deepEqual(sleeps, [AI_ASSISTANT_RETRY_DELAY_MS]);
  assert.equal(errors.length, 0, errors.join("\n"));

  const retryLogs = parseAiLogs<Record<string, unknown>>(warnings);
  assert.equal(retryLogs.length, 1, warnings.join("\n"));
  const retryLog = retryLogs[0];
  assert.ok(retryLog);
  assert.equal(retryLog.event, "ai_grocery_assistant_retry");
  assert.equal(retryLog.requestId, "req-retry-rpc-0001");
  assert.equal(retryLog.model, TEST_MODEL);
  assert.equal(retryLog.attempt, 2);
  assert.equal(retryLog.previousAttempt, 1);
  assert.equal(retryLog.category, "provider_unavailable_error");
  assert.equal(retryLog.providerStatus, null);
  assert.equal(retryLog.providerErrorCode, "UNAVAILABLE");
  assert.equal(retryLog.delayMs, AI_ASSISTANT_RETRY_DELAY_MS);
});

test("stops after exactly two attempts when provider 503 persists and preserves the error contract", async () => {
  const sleeps: number[] = [];
  const rawDetail = "RAW_PROVIDER_503_PERSISTENT";
  const { dependencies, calls } = createMockDependencies({
    retrySleep: async (delayMs) => {
      sleeps.push(delayMs);
    },
    generateContent: async () => {
      throw new MockProviderError(
        JSON.stringify({
          error: {
            code: 503,
            message: rawDetail,
            status: "UNAVAILABLE",
          },
        }),
        503,
      );
    },
  });

  const { errors, warnings } = await captureConsoleOutput(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      const result = await postJson(
        url,
        { message: VALID_MESSAGE },
        { "x-request-id": "req-retry-fail-503" },
      );

      assert.equal(result.status, 503);
      assert.deepEqual(result.body, {
        status: "error",
        message: UNAVAILABLE_MESSAGE,
      });
      assert.equal(result.headers.get("x-request-id"), "req-retry-fail-503");
      assert.equal(result.text.includes(rawDetail), false);
    });

    return undefined;
  });

  assert.equal(calls.generateContent.length, 2);
  assert.deepEqual(sleeps, [AI_ASSISTANT_RETRY_DELAY_MS]);

  const retryLogs = parseAiLogs<Record<string, unknown>>(warnings);
  assert.equal(retryLogs.length, 1, warnings.join("\n"));
  const retryLog = retryLogs[0];
  assert.ok(retryLog);
  assert.equal(retryLog.event, "ai_grocery_assistant_retry");
  assert.equal(retryLog.requestId, "req-retry-fail-503");
  assert.equal(retryLog.model, TEST_MODEL);
  assert.equal(retryLog.attempt, 2);
  assert.equal(retryLog.previousAttempt, 1);
  assert.equal(retryLog.maxAttempts, AI_ASSISTANT_MAX_ATTEMPTS);
  assert.equal(retryLog.category, "provider_unavailable_error");
  assert.equal(retryLog.providerStatus, 503);
  assert.equal(retryLog.providerErrorCode, "UNAVAILABLE");
  assert.equal(retryLog.delayMs, AI_ASSISTANT_RETRY_DELAY_MS);

  const failureLogs = parseAiLogs<Record<string, unknown>>(errors);
  assert.equal(failureLogs.length, 1, errors.join("\n"));
  const failureLog = failureLogs[0];
  assert.ok(failureLog);
  assert.equal(failureLog.event, "ai_grocery_assistant_failure");
  assert.equal(failureLog.requestId, "req-retry-fail-503");
  assert.equal(failureLog.category, "provider_unavailable_error");
  assert.equal(failureLog.httpStatus, 503);
  assert.equal(failureLog.providerStatus, 503);
  assert.equal(failureLog.providerErrorCode, "UNAVAILABLE");
  assert.equal(failureLog.model, TEST_MODEL);

  for (const line of [...errors, ...warnings]) {
    assert.equal(line.includes(rawDetail), false);
  }
});

test("bounded retry helper hard-caps attempts at two and waits 750 ms", async () => {
  let attempts = 0;
  const sleeps: number[] = [];

  await assert.rejects(
    runWithBoundedRetry(
      async () => {
        attempts += 1;
        throw new Error("RETRYABLE_SENTINEL");
      },
      {
        maxAttempts: 5,
        shouldRetry: () => true,
        sleep: async (delayMs) => {
          sleeps.push(delayMs);
        },
      },
    ),
    /RETRYABLE_SENTINEL/,
  );

  assert.equal(AI_ASSISTANT_MAX_ATTEMPTS, 2);
  assert.equal(AI_ASSISTANT_RETRY_DELAY_MS, 750);
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [750]);
});

test("does not retry quota, authentication, request, model, timeout, network, server, unknown, or non-UNAVAILABLE RPC errors", async () => {
  const rawSentinel = "RAW_NON_RETRY_SENTINEL";
  const timeoutError = Object.assign(new Error(`${rawSentinel} timeout`), {
    name: "TimeoutError",
  });
  const networkError = Object.assign(new TypeError("fetch failed"), {
    cause: { code: "ECONNREFUSED" },
  });
  const rpcOverloaded = Object.assign(
    new Error(
      JSON.stringify({
        error: {
          message: `${rawSentinel} overloaded`,
          status: "OVERLOADED",
        },
      }),
    ),
    { name: "ApiError" },
  );

  const rows: Array<{
    label: string;
    error: Error;
    status: number;
    message: string;
    category: string;
  }> = [
    {
      label: "HTTP 429 quota",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 429,
            message: `${rawSentinel} quota`,
            status: "RESOURCE_EXHAUSTED",
          },
        }),
        429,
      ),
      status: 429,
      message: BUSY_MESSAGE,
      category: "provider_quota_error",
    },
    {
      label: "invalid API key",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 400,
            message: `${rawSentinel} api key`,
            status: "INVALID_ARGUMENT",
            details: [{ reason: "API_KEY_INVALID" }],
          },
        }),
        400,
      ),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "provider_authentication_error",
    },
    {
      label: "HTTP 400 request error",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 400,
            message: `${rawSentinel} bad request`,
            status: "INVALID_ARGUMENT",
          },
        }),
        400,
      ),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "provider_invalid_request_error",
    },
    {
      label: "HTTP 404 model error",
      error: new MockProviderError(
        JSON.stringify({
          error: {
            code: 404,
            message: `${rawSentinel} missing model`,
            status: "NOT_FOUND",
          },
        }),
        404,
      ),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "provider_model_error",
    },
    {
      label: "timeout",
      error: timeoutError,
      status: 504,
      message: TIMEOUT_MESSAGE,
      category: "timeout_error",
    },
    {
      label: "network error",
      error: networkError,
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "network_error",
    },
    {
      label: "provider 500",
      error: new MockProviderError(`${rawSentinel} server`, 500),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "provider_server_error",
    },
    {
      label: "unknown error",
      error: new Error(`${rawSentinel} unknown`),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      category: "unknown_error",
    },
    {
      label: "RPC OVERLOADED is not UNAVAILABLE",
      error: rpcOverloaded,
      status: 503,
      message: UNAVAILABLE_MESSAGE,
      category: "provider_unavailable_error",
    },
  ];

  const queuedErrors = rows.map((row) => row.error);
  const sleeps: number[] = [];
  const { dependencies, calls } = createMockDependencies({
    retrySleep: async (delayMs) => {
      sleeps.push(delayMs);
    },
    generateContent: async () => {
      const error = queuedErrors.shift();
      if (!error) {
        throw new Error("No provider error queued.");
      }
      throw error;
    },
  });

  const { errors, warnings } = await captureConsoleOutput(async () => {
    await withTestServer(createTestApp(dependencies), async (url) => {
      for (const [index, row] of rows.entries()) {
        const requestId = `req-no-retry-${index}`;
        const result = await postJson(
          url,
          { message: VALID_MESSAGE },
          { "x-request-id": requestId },
        );

        assert.equal(result.status, row.status, row.label);
        assert.deepEqual(
          result.body,
          { status: "error", message: row.message },
          row.label,
        );
        assert.equal(result.headers.get("x-request-id"), requestId, row.label);
        assert.equal(result.text.includes(rawSentinel), false, row.label);
      }
    });

    return undefined;
  });

  assert.equal(calls.generateContent.length, rows.length);
  assert.deepEqual(sleeps, []);
  assert.equal(warnings.length, 0, warnings.join("\n"));

  const failureLogs = parseAiLogs<Record<string, unknown>>(errors);
  assert.equal(failureLogs.length, rows.length, errors.join("\n"));

  rows.forEach((row, index) => {
    const log = failureLogs[index];
    assert.ok(log, row.label);
    assert.equal(log.event, "ai_grocery_assistant_failure", row.label);
    assert.equal(log.requestId, `req-no-retry-${index}`, row.label);
    assert.equal(log.model, TEST_MODEL, row.label);
    assert.equal(log.category, row.category, row.label);
  });

  for (const line of [...errors, ...warnings]) {
    assert.equal(line.includes(rawSentinel), false);
  }
});
