export const AI_ASSISTANT_MAX_ATTEMPTS = 2;
export const AI_ASSISTANT_RETRY_DELAY_MS = 750;

export interface BoundedRetryInfo {
  attempt: number;
  nextAttempt: number;
  delayMs: number;
  error: unknown;
}

export interface BoundedRetryOptions {
  shouldRetry: (error: unknown) => boolean;
  onRetry?: (info: BoundedRetryInfo) => void;
  sleep?: (delayMs: number) => Promise<void>;
  delayMs?: number;
  maxAttempts?: number;
}

function defaultSleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

/**
 * Runs an async operation with at most one retry. Even if a larger
 * maxAttempts value is supplied, the hard cap remains two total attempts.
 */
export async function runWithBoundedRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: BoundedRetryOptions,
): Promise<T> {
  const requestedMaxAttempts = options.maxAttempts ?? AI_ASSISTANT_MAX_ATTEMPTS;
  const maxAttempts = Math.max(
    1,
    Math.min(Math.floor(requestedMaxAttempts), AI_ASSISTANT_MAX_ATTEMPTS),
  );
  const delayMs = Math.max(
    0,
    options.delayMs ?? AI_ASSISTANT_RETRY_DELAY_MS,
  );
  const sleep = options.sleep ?? defaultSleep;

  let attempt = 1;

  while (true) {
    try {
      return await operation(attempt);
    } catch (error) {
      const canRetry =
        attempt < maxAttempts && options.shouldRetry(error);

      if (!canRetry) {
        throw error;
      }

      const nextAttempt = attempt + 1;

      options.onRetry?.({ attempt, nextAttempt, delayMs, error });

      if (delayMs > 0) {
        await sleep(delayMs);
      }

      attempt = nextAttempt;
    }
  }
}
