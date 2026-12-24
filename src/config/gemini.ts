export const DEFAULT_GEMINI_MODEL = "gemini-helium";

/**
 * Safe configuration error. Messages only ever name the setting and never
 * include credential values.
 */
export class GeminiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiConfigurationError";
  }
}

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;
const WHITESPACE_PATTERN = /\s/;
const API_KEY_MAX_LENGTH = 512;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * The Gemini API key is optional so non-AI routes can keep working when AI is
 * not configured. A blank value is treated as missing. Validation errors
 * never echo the supplied key.
 */
export function parseGeminiApiKey(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const apiKey = value.trim();

  if (apiKey.length === 0) {
    return undefined;
  }

  if (
    apiKey.length > API_KEY_MAX_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(apiKey) ||
    WHITESPACE_PATTERN.test(apiKey)
  ) {
    throw new GeminiConfigurationError(
      "GEMINI_API_KEY must be 1-512 characters without whitespace or control characters.",
    );
  }

  return apiKey;
}

/**
 * Uses the current official Gemini API quickstart model when unset or blank.
 * Model identifiers stay configurable without hard-coding a closed allowlist.
 */
export function parseGeminiModel(value: string | undefined): string {
  const model = value?.trim();

  if (!model) {
    return DEFAULT_GEMINI_MODEL;
  }

  if (!MODEL_PATTERN.test(model)) {
    throw new GeminiConfigurationError(
      "GEMINI_MODEL must be 1-128 characters using letters, digits, dots, underscores, or hyphens, and start with a letter or digit.",
    );
  }

  return model;
}

export interface GeminiProviderOptions {
  readonly apiKey: string | undefined;
  readonly model: string | undefined;
}

/**
 * Immutable server-side Gemini configuration. The API key is held in a private
 * field so it is omitted from console/util inspection and JSON serialization;
 * only safe metadata is exposed through `toJSON`.
 */
export class GeminiProvider {
  readonly model: string;

  readonly #apiKey: string | undefined;

  constructor(options: GeminiProviderOptions) {
    this.#apiKey = parseGeminiApiKey(options.apiKey);
    this.model = parseGeminiModel(options.model);

    Object.freeze(this);
  }

  get isConfigured(): boolean {
    return this.#apiKey !== undefined;
  }

  /** Server-side only credential accessor; never serialize or log it. */
  getApiKey(): string {
    if (this.#apiKey === undefined) {
      throw new GeminiConfigurationError(
        "Gemini AI is not configured. Set GEMINI_API_KEY on the server.",
      );
    }

    return this.#apiKey;
  }

  toJSON(): {
    model: string;
    isConfigured: boolean;
  } {
    return {
      model: this.model,
      isConfigured: this.isConfigured,
    };
  }
}
