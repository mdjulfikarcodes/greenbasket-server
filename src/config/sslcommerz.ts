export const SSLCOMMERZ_SANDBOX_BASE_URL = "https://sandbox.sslcommerz.com";
export const SSLCOMMERZ_LIVE_BASE_URL = "https://securepay.sslcommerz.com";

export type SslCommerzMode = "sandbox" | "live";

export interface SslCommerzEndpoints {
  readonly baseUrl: string;
  readonly initUrl: string;
  readonly validationUrl: string;
  readonly refundUrl: string;
  readonly transactionStatusUrl: string;
}

export interface SslCommerzProviderOptions {
  readonly storeId: string;
  readonly storePass: string;
  readonly isLive: boolean;
  readonly serverUrl: string;
}

/**
 * Safe configuration error. Messages only ever name the offending setting and
 * never include credential values or credential-bearing URLs.
 */
export class SslCommerzConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SslCommerzConfigurationError";
  }
}

const STORE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;
const STORE_PASS_MAX_LENGTH = 512;

export function parseSslCommerzStoreId(value: string | undefined): string {
  const storeId = value?.trim();

  if (!storeId) {
    throw new SslCommerzConfigurationError(
      "Missing required environment variable: SSLCOMMERZ_STORE_ID.",
    );
  }

  if (!STORE_ID_PATTERN.test(storeId)) {
    throw new SslCommerzConfigurationError(
      "SSLCOMMERZ_STORE_ID must be 1-128 characters using letters, digits, dots, underscores, or hyphens.",
    );
  }

  return storeId;
}

export function parseSslCommerzStorePass(value: string | undefined): string {
  const storePass = value?.trim();

  if (!storePass) {
    throw new SslCommerzConfigurationError(
      "Missing required environment variable: SSLCOMMERZ_STORE_PASS.",
    );
  }

  if (
    storePass.length > STORE_PASS_MAX_LENGTH ||
    CONTROL_CHARACTER_PATTERN.test(storePass)
  ) {
    throw new SslCommerzConfigurationError(
      "SSLCOMMERZ_STORE_PASS must be 1-512 characters without control characters.",
    );
  }

  return storePass;
}

/**
 * Sandbox is the safe default. Live mode is enabled only when the flag is
 * explicitly set to "true". Malformed values never echo the supplied value.
 */
export function parseSslCommerzIsLive(value: string | undefined): boolean {
  const flag = value?.trim().toLowerCase();

  if (flag === undefined || flag.length === 0) {
    return false;
  }

  if (flag === "true") {
    return true;
  }

  if (flag === "false") {
    return false;
  }

  throw new SslCommerzConfigurationError(
    'SSLCOMMERZ_STORE_IS_LIVE must be either "true" (live) or "false" (sandbox).',
  );
}

export function resolveSslCommerzEndpoints(isLive: boolean): SslCommerzEndpoints {
  const baseUrl = isLive
    ? SSLCOMMERZ_LIVE_BASE_URL
    : SSLCOMMERZ_SANDBOX_BASE_URL;

  const transactionStatusUrl = `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php`;

  return Object.freeze({
    baseUrl,
    initUrl: `${baseUrl}/gwprocess/v4/api.php`,
    validationUrl: `${baseUrl}/validator/api/validationserverAPI.php`,
    refundUrl: transactionStatusUrl,
    transactionStatusUrl,
  });
}

/**
 * Typed SSLCommerz configuration provider for future payment integration.
 * Credentials are held in private class fields so they are omitted from
 * console/util inspection and JSON serialization; only safe metadata is
 * exposed through `toJSON`.
 */
export class SslCommerzProvider {
  readonly mode: SslCommerzMode;
  readonly isLive: boolean;
  readonly baseUrl: string;
  readonly serverUrl: string;
  readonly endpoints: SslCommerzEndpoints;

  readonly #storeId: string;
  readonly #storePass: string;

  constructor(options: SslCommerzProviderOptions) {
    this.#storeId = parseSslCommerzStoreId(options.storeId);
    this.#storePass = parseSslCommerzStorePass(options.storePass);
    this.isLive = options.isLive === true;
    this.mode = this.isLive ? "live" : "sandbox";
    this.endpoints = resolveSslCommerzEndpoints(this.isLive);
    this.baseUrl = this.endpoints.baseUrl;
    this.serverUrl = options.serverUrl;

    Object.freeze(this);
  }

  /** Server-side only credential accessors; never serialize or log them. */
  get storeId(): string {
    return this.#storeId;
  }

  get storePass(): string {
    return this.#storePass;
  }

  toJSON(): {
    mode: SslCommerzMode;
    isLive: boolean;
    baseUrl: string;
    serverUrl: string;
    endpoints: SslCommerzEndpoints;
  } {
    return {
      mode: this.mode,
      isLive: this.isLive,
      baseUrl: this.baseUrl,
      serverUrl: this.serverUrl,
      endpoints: this.endpoints,
    };
  }
}
