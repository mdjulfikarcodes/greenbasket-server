import type { RequestHandler } from "express";

import {
  verifySessionCookie,
  type AuthenticatedUser,
} from "../lib/session-verifier.js";

interface SessionUserWithRole {
  id?: unknown;
  role?: unknown;
  isActive?: unknown;
}

/**
 * Resolves the Better Auth session through the frontend-hosted auth server,
 * re-reads the authoritative role and activation status from MongoDB, and
 * stores the trusted user in `response.locals`. Responds with 401 when no
 * valid session exists and 403 when the account is deactivated.
 */
export const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    const user: AuthenticatedUser | null = await verifySessionCookie(
      request.headers.cookie,
    );

    if (!user) {
      response.status(401).json({
        status: "error",
        message: "Authentication is required.",
      });
      return;
    }

    if (!user.isActive) {
      response.status(403).json({
        status: "error",
        message:
          user.role === "STORE_MANAGER"
            ? "This store manager account is deactivated."
            : "This account has been deactivated.",
      });
      return;
    }

    response.locals.session = { user };
    response.locals.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Allows only authenticated users whose server-side trusted user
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
 * Allows only authenticated users whose server-side trusted user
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
