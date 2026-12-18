import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { APIError, betterAuth, type StandardSchemaV1 } from "better-auth";
import { ObjectId } from "mongodb";

import { getDb, getMongoClient } from "../config/db.js";
import { env } from "../config/env.js";

const AUTH_USER_COLLECTION = "user";
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

interface AuthUserActivationRecord {
  _id: ObjectId;
  role?: unknown;
  isActive?: unknown;
}

function parseAuthUserId(value: unknown): ObjectId | null {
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

export const USER_ROLES = ["NORMAL_USER", "STORE_MANAGER"] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const DEFAULT_USER_ROLE: UserRole = "NORMAL_USER";

export function isUserRole(value: unknown): value is UserRole {
  return (
    typeof value === "string" &&
    (USER_ROLES as readonly string[]).includes(value)
  );
}

const roleInputValidator: StandardSchemaV1<string, string> = {
  "~standard": {
    version: 1,
    vendor: "greenbasket",
    validate(value) {
      if (isUserRole(value)) {
        return { value };
      }

      return {
        issues: [
          {
            message: "Role must be either NORMAL_USER or STORE_MANAGER.",
          },
        ],
      };
    },
  },
};

const googleClientId = env.googleClientId;
const googleClientSecret = env.googleClientSecret;

export const isGoogleAuthEnabled = Boolean(googleClientId && googleClientSecret);

if ((googleClientId && !googleClientSecret) || (!googleClientId && googleClientSecret)) {
  console.warn(
    "[auth] Google OAuth is disabled because both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required.",
  );
}

export const auth = betterAuth({
  baseURL: env.betterAuthUrl,
  basePath: "/api/auth",
  secret: env.betterAuthSecret,
  trustedOrigins: [env.clientUrl],
  database: mongodbAdapter(getDb(), {
    client: getMongoClient(),
    // Standalone/local MongoDB deployments do not support multi-document transactions.
    transaction: false,
  }),
  emailAndPassword: {
    enabled: true,
    // Matches the minimum password length validated by the frontend.
    minPasswordLength: 6,
    maxPasswordLength: 128,
  },
  socialProviders: {
    ...(googleClientId && googleClientSecret
      ? {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
        }
      : {}),
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: DEFAULT_USER_ROLE,
        input: true,
        validator: {
          input: roleInputValidator,
        },
      },
      isActive: {
        type: "boolean",
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const role = (user as { role?: unknown }).role ?? DEFAULT_USER_ROLE;

          if (!isUserRole(role)) {
            throw new APIError("BAD_REQUEST", {
              message: "Role must be either NORMAL_USER or STORE_MANAGER.",
            });
          }

          return { data: { role } };
        },
      },
      update: {
        before: async (user) => {
          if ("role" in user && user.role !== undefined) {
            throw new APIError("BAD_REQUEST", {
              message: "Role cannot be changed after registration.",
            });
          }
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const userId = parseAuthUserId(
            (session as { userId?: unknown }).userId,
          );

          if (!userId) {
            return;
          }

          const user = await getDb()
            .collection<AuthUserActivationRecord>(AUTH_USER_COLLECTION)
            .findOne(
              { _id: userId },
              { projection: { role: 1, isActive: 1 } },
            );

          if (user?.role === "STORE_MANAGER" && user.isActive === false) {
            throw new APIError("FORBIDDEN", {
              message:
                "This store manager account has been deactivated. Contact an administrator.",
            });
          }
        },
      },
    },
  },
  advanced: {
    useSecureCookies: env.isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: env.isProduction ? "none" : "lax",
      path: "/",
    },
  },
});
