import { MongoServerError } from "mongodb";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/**
 * Converts known MongoDB write errors into safe HTTP errors.
 * Unknown errors are returned unchanged for the global error handler to
 * respond to with a generic 500 message.
 */
export function mapMongoError(
  error: unknown,
  duplicateMessage = "A record with the same unique value already exists.",
): unknown {
  if (error instanceof MongoServerError && error.code === 11000) {
    return new HttpError(409, duplicateMessage);
  }

  return error;
}
