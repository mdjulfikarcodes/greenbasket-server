import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { ObjectId } from "mongodb";

import { getDb } from "../config/db.js";
import { auth } from "../lib/auth.js";

const AUTH_USER_COLLECTION = "user";
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

interface SessionUserWithRole {
  id?: unknown;
  role?: unknown;
  isActive?: unknown;
}

interface AuthUserActivationRecord {
  _id: ObjectId;
  role?: unknown;
  isActive?: unknown;
}

function parseSessionUserId(value: unknown): ObjectId | null {
  if (value instanceof ObjectId) {
    return value;
  }

  if (
    typeof value === "string" &&
    OBJECT_ID_PATTERN.test(value) &&
    ObjectId.isValid(value)
  ) {
    return new ObjectId(value);
  }

  return null;
}

/**
 * Resolves the Better Auth session from the request cookies and stores it in
 * `response.locals`. Responds with 401 when no valid session exists.
 */
export const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });

    if (!session) {
      response.status(401).json({
        status: "error",
        message: "Authentication is required.",
      });
      return;
    }

    const sessionUser = session.user as SessionUserWithRole;

    if (sessionUser.role === "STORE_MANAGER") {
      const userId = parseSessionUserId(sessionUser.id);
      const currentUser = userId
        ? await getDb()
            .collection<AuthUserActivationRecord>(AUTH_USER_COLLECTION)
            .findOne(
              { _id: userId },
              { projection: { isActive: 1 } },
            )
        : null;

      if (!currentUser || currentUser.isActive === false) {
        response.status(403).json({
          status: "error",
          message: "This store manager account is deactivated.",
        });
        return;
      }
    }

    response.locals.session = session;
    response.locals.user = session.user;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Allows only authenticated users whose server-side Better Auth session user
 * has one of the specified roles. Must run after `requireAuth`.
 */
export function requireRoles(...allowedRoles: readonly string[]): RequestHandler {
  return (_request, response, next) => {
    const user = response.locals.user as SessionUserWithRole | undefined;

    if (!user) {
      response.status(401).json({
        status: "error",
        message: "Authentication is required.",
      });
      return;
    }

    if (
      typeof user.role !== "string" ||
      !allowedRoles.includes(user.role)
    ) {
      response.status(403).json({
        status: "error",
        message: "Insufficient permissions for this operation.",
      });
      return;
    }

    next();
  };
}

/**
 * Allows only authenticated users whose server-side Better Auth session user
 * has the ADMIN role. Must run after `requireAuth`.
 */
export const requireAdmin: RequestHandler = (_request, response, next) => {
  const user = response.locals.user as SessionUserWithRole | undefined;

  if (!user) {
    response.status(401).json({
      status: "error",
      message: "Authentication is required.",
    });
    return;
  }

  if (user.role !== "ADMIN") {
    response.status(403).json({
      status: "error",
      message: "Admin access is required.",
    });
    return;
  }

  next();
};
