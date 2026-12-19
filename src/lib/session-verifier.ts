import { ObjectId } from "mongodb";

import { getDb } from "../config/db.js";
import { env } from "../config/env.js";
import { HttpError } from "../utils/http-error.js";

const AUTH_USER_COLLECTION = "user";
const AUTH_SESSION_PATH = "/api/auth/get-session";
const VERIFICATION_TIMEOUT_MS = 5_000;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const APP_ROLES = new Set(["ADMIN", "STORE_MANAGER", "NORMAL_USER"]);

export type AppUserRole = "ADMIN" | "STORE_MANAGER" | "NORMAL_USER";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: AppUserRole;
  isActive: boolean;
  createdAt: Date;
}

interface AuthUserRecord {
  _id: ObjectId;
  name?: unknown;
  email?: unknown;
  image?: unknown;
  role?: unknown;
  isActive?: unknown;
  createdAt?: unknown;
}

interface AuthServerPayload {
  session?: unknown;
  user?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeObjectIdString(value: unknown): string | null {
  if (value instanceof ObjectId) {
    return value.toHexString();
  }

  if (
    typeof value === "string" &&
    OBJECT_ID_PATTERN.test(value) &&
    ObjectId.isValid(value)
  ) {
    return value.toLowerCase();
  }

  return null;
}

function serviceUnavailable(): HttpError {
  return new HttpError(
    503,
    "Authentication service is temporarily unavailable.",
  );
}

/**
 * Requests an authoritative session lookup from the frontend-hosted Better
 * Auth server. Only the browser's Cookie header is forwarded; no identity or
 * role claims from the client are used. The response body is never logged.
 */
async function fetchSessionFromAuthServer(
  cookieHeader: string,
): Promise<unknown> {
  let response: Response;

  try {
    response = await fetch(
      `${env.authServerUrl}${AUTH_SESSION_PATH}?disableCookieCache=true&disableRefresh=true`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Cookie: cookieHeader,
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(VERIFICATION_TIMEOUT_MS),
      },
    );
  } catch {
    console.error(
      "[auth] Unable to reach the authentication server for session verification.",
    );
    throw serviceUnavailable();
  }

  if (!response.ok) {
    console.error(
      `[auth] Authentication server returned HTTP ${response.status} during session verification.`,
    );
    throw serviceUnavailable();
  }

  try {
    return (await response.json()) as unknown;
  } catch {
    console.error(
      "[auth] Authentication server returned an invalid session response.",
    );
    throw serviceUnavailable();
  }
}

function assertSessionPayload(
  payload: unknown,
): { userId: string; expiresAt: Date } | null {
  if (payload === null) {
    return null;
  }

  if (!isRecord(payload)) {
    throw serviceUnavailable();
  }

  const record = payload as AuthServerPayload;

  if (!isRecord(record.session) || !isRecord(record.user)) {
    throw serviceUnavailable();
  }

  const userId = normalizeObjectIdString(record.user.id);
  const sessionUserId = normalizeObjectIdString(record.session.userId);
  const expiresAtValue = record.session.expiresAt;

  if (!userId || !sessionUserId) {
    throw serviceUnavailable();
  }

  if (userId !== sessionUserId) {
    return null;
  }

  const expiresAt =
    typeof expiresAtValue === "string" || typeof expiresAtValue === "number"
      ? new Date(expiresAtValue)
      : null;

  if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
    throw serviceUnavailable();
  }

  if (expiresAt.getTime() <= Date.now()) {
    return null;
  }

  return { userId, expiresAt };
}

async function resolveTrustedUser(
  userId: string,
): Promise<AuthenticatedUser | null> {
  const user = await getDb()
    .collection<AuthUserRecord>(AUTH_USER_COLLECTION)
    .findOne(
      { _id: new ObjectId(userId) },
      {
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          image: 1,
          role: 1,
          isActive: 1,
          createdAt: 1,
        },
      },
    );

  if (!user) {
    return null;
  }

  if (typeof user.role !== "string" || !APP_ROLES.has(user.role)) {
    throw new HttpError(
      403,
      "This account does not have permission to access the application.",
    );
  }

  return {
    id: user._id.toHexString(),
    name: typeof user.name === "string" ? user.name : "",
    email: typeof user.email === "string" ? user.email : "",
    image:
      typeof user.image === "string" && user.image.length > 0
        ? user.image
        : null,
    role: user.role as AppUserRole,
    isActive: user.isActive !== false,
    createdAt: user.createdAt instanceof Date ? user.createdAt : new Date(0),
  };
}

/**
 * Verifies the Better Auth session cookie against the frontend-hosted Better
 * Auth server and resolves the authoritative role/activation state from
 * MongoDB. Returns null for missing, invalid, or expired sessions.
 */
export async function verifySessionCookie(
  cookieHeader: string | undefined,
): Promise<AuthenticatedUser | null> {
  if (!cookieHeader || cookieHeader.trim().length === 0) {
    return null;
  }

  const payload = await fetchSessionFromAuthServer(cookieHeader);
  const session = assertSessionPayload(payload);

  if (!session) {
    return null;
  }

  return resolveTrustedUser(session.userId);
}
