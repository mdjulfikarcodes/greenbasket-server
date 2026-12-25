import {
  ThinkingLevel,
  type GenerateContentParameters,
} from "@google/genai";
import type { RequestHandler, Response } from "express";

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
import { mapMongoError } from "../utils/http-error.js";
import { parseGroceryAssistantInput } from "../validations/ai-grocery-assistant.validation.js";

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

export interface GroceryAssistantDependencies {
  isConfigured: () => boolean;
  getModel: () => string;
  fetchCatalogue: (message: string) => Promise<GroceryCatalogue>;
  generateContent: (request: {
    model: string;
    systemInstruction: string;
    contents: string;
  }) => Promise<string>;
}

interface SafeAssistantError {
  status: number;
  message: string;
  logReason: string;
}

function getProviderStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return undefined;
  }

  const rawStatus = (error as { status?: unknown }).status;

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

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) {
    return false;
  }

  const name = (error as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function mapAssistantProviderError(error: unknown): SafeAssistantError {
  if (error instanceof GeminiConfigurationError) {
    return {
      status: 503,
      message: ASSISTANT_UNAVAILABLE_MESSAGE,
      logReason: "missing Gemini configuration",
    };
  }

  const providerStatus = getProviderStatus(error);

  if (providerStatus === 503) {
    return {
      status: 503,
      message: ASSISTANT_UNAVAILABLE_MESSAGE,
      logReason: "provider status 503",
    };
  }

  if (providerStatus === 429) {
    return {
      status: 429,
      message: ASSISTANT_BUSY_MESSAGE,
      logReason: "provider status 429",
    };
  }

  if (
    providerStatus === 408 ||
    providerStatus === 504 ||
    isTimeoutError(error)
  ) {
    return {
      status: 504,
      message: ASSISTANT_TIMEOUT_MESSAGE,
      logReason:
        providerStatus !== undefined
          ? `provider status ${providerStatus}`
          : "request timeout",
    };
  }

  return {
    status: 502,
    message: ASSISTANT_PROVIDER_ERROR_MESSAGE,
    logReason:
      providerStatus !== undefined
        ? `provider status ${providerStatus}`
        : "unknown provider error",
  };
}

function sendSafeError(response: Response, error: SafeAssistantError): void {
  console.error(
    `[ai] Grocery assistant request failed (${error.logReason}).`,
  );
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
    let input;

    try {
      input = parseGroceryAssistantInput(request.body);
    } catch (error) {
      next(error);
      return;
    }

    if (!dependencies.isConfigured()) {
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
      const prompt = buildGroceryAssistantPrompt(input.message, catalogue);
      rawOutput = await dependencies.generateContent({
        model,
        systemInstruction: prompt.systemInstruction,
        contents: prompt.contents,
      });
    } catch (error) {
      sendSafeError(response, mapAssistantProviderError(error));
      return;
    }

    let parsedOutput;

    try {
      parsedOutput = parseGroceryAssistantOutput(rawOutput);
    } catch (error) {
      if (error instanceof GroceryAssistantOutputError) {
        console.error(
          "[ai] Grocery assistant returned invalid structured output.",
        );
      } else {
        console.error("[ai] Grocery assistant output could not be parsed.");
      }

      response.status(502).json({
        status: "error",
        message: ASSISTANT_INVALID_OUTPUT_MESSAGE,
      });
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
