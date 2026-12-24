import { HttpError } from "../utils/http-error.js";

export const AI_ASSISTANT_MESSAGE_MAX_LENGTH = 1000;

const BODY_FIELDS = new Set(["message"]);

export interface GroceryAssistantInput {
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseGroceryAssistantInput(
  body: unknown,
): GroceryAssistantInput {
  if (!isRecord(body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }

  const unexpectedFields = Object.keys(body).filter(
    (field) => !BODY_FIELDS.has(field),
  );

  if (unexpectedFields.length > 0) {
    throw new HttpError(
      400,
      `Unexpected field(s) in request body: ${unexpectedFields.join(", ")}.`,
    );
  }

  const rawMessage = body.message;

  if (rawMessage === undefined) {
    throw new HttpError(400, "message is required.");
  }

  if (typeof rawMessage !== "string") {
    throw new HttpError(400, "message must be a string.");
  }

  const message = rawMessage.trim();

  if (message.length === 0) {
    throw new HttpError(400, "message cannot be empty.");
  }

  if (message.length > AI_ASSISTANT_MESSAGE_MAX_LENGTH) {
    throw new HttpError(
      400,
      `message must be at most ${AI_ASSISTANT_MESSAGE_MAX_LENGTH} characters.`,
    );
  }

  return { message };
}
