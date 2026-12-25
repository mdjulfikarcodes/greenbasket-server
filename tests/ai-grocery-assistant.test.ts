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
}

interface MockDependencyOptions {
  configured?: boolean;
  model?: string;
  catalogue?: GroceryCatalogue;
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

  return { status: response.status, body: parsedBody, text };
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
  }> = [
    {
      label: "missing runtime configuration",
      error: new GeminiConfigurationError(
        "Gemini AI is not configured. Set GEMINI_API_KEY on the server.",
      ),
      status: 503,
      message: UNAVAILABLE_MESSAGE,
      rawDetail: "GEMINI_API_KEY",
    },
    {
      label: "provider 503",
      error: new MockProviderError("RAW_PROVIDER_503_DETAIL", 503),
      status: 503,
      message: UNAVAILABLE_MESSAGE,
      rawDetail: "RAW_PROVIDER_503_DETAIL",
    },
    {
      label: "provider 429",
      error: new MockProviderError("RAW_PROVIDER_429_DETAIL", 429),
      status: 429,
      message: BUSY_MESSAGE,
      rawDetail: "RAW_PROVIDER_429_DETAIL",
    },
    {
      label: "timeout",
      error: Object.assign(new Error("RAW_TIMEOUT_DETAIL"), {
        name: "TimeoutError",
      }),
      status: 504,
      message: TIMEOUT_MESSAGE,
      rawDetail: "RAW_TIMEOUT_DETAIL",
    },
    {
      label: "other provider status",
      error: new MockProviderError("RAW_PROVIDER_500_DETAIL", 500),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      rawDetail: "RAW_PROVIDER_500_DETAIL",
    },
    {
      label: "unknown provider error",
      error: new Error("RAW_UNKNOWN_PROVIDER_DETAIL"),
      status: 502,
      message: PROVIDER_ERROR_MESSAGE,
      rawDetail: "RAW_UNKNOWN_PROVIDER_DETAIL",
    },
  ];
  const queuedErrors = providerCases.map((item) => item.error);
  const { dependencies, calls } = createMockDependencies({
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
  assert.equal(calls.generateContent.length, providerCases.length);
  assert.equal(queuedErrors.length, 0);
});
