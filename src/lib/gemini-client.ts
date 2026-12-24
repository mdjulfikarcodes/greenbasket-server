import { GoogleGenAI } from "@google/genai";

import { env } from "../config/env.js";
import { GeminiConfigurationError } from "../config/gemini.js";

let geminiClient: GoogleGenAI | undefined;

export function isGeminiConfigured(): boolean {
  return env.gemini.isConfigured;
}

export function getGeminiModel(): string {
  return env.gemini.model;
}

/**
 * Lazily creates the reusable server-side Gemini client. Importing this module
 * never requires GEMINI_API_KEY, so non-AI routes remain available when AI is
 * not configured. Missing or invalid configuration raises a safe error before
 * any provider request is made.
 */
export function getGeminiClient(): GoogleGenAI {
  if (geminiClient) {
    return geminiClient;
  }

  const apiKey = env.gemini.getApiKey();

  try {
    const client = new GoogleGenAI({ apiKey });
    geminiClient = client;
    return client;
  } catch {
    throw new GeminiConfigurationError(
      "Gemini AI client could not be initialized. Check the server configuration.",
    );
  }
}
