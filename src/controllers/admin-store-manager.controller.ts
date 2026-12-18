import type { Request, RequestHandler, Response } from "express";
import { ObjectId, type Filter } from "mongodb";

import { getDb } from "../config/db.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import {
  assertEmptyRequestBody,
  parseStoreManagerId,
  parseStoreManagerListQuery,
} from "../validations/admin-store-manager.validation.js";

const AUTH_USER_COLLECTION = "user";
const AUTH_SESSION_COLLECTION = "session";
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

interface AuthUserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  createdAt: Date;
  updatedAt?: Date;
}

interface StoreManagerProfile {
  _id: string;
  name: string;
  email: string;
  image: string | null;
  isActive: boolean;
  createdAt: Date;
}

function getAuthUsersCollection() {
  return getDb().collection<AuthUserDocument>(AUTH_USER_COLLECTION);
}

function getAuthenticatedUserId(response: Response): ObjectId {
  const user = response.locals.user as { id?: unknown } | undefined;
  const rawId = user?.id;

  if (rawId instanceof ObjectId) {
    return rawId;
  }

  if (
    typeof rawId === "string" &&
    OBJECT_ID_PATTERN.test(rawId) &&
    ObjectId.isValid(rawId)
  ) {
    return new ObjectId(rawId);
  }

  throw new HttpError(401, "Authentication is required.");
}

function toStoreManagerProfile(
  user: AuthUserDocument,
): StoreManagerProfile {
  return {
    _id: user._id.toHexString(),
    name: user.name,
    email: user.email,
    image:
      typeof user.image === "string" && user.image.length > 0
        ? user.image
        : null,
    isActive: user.isActive !== false,
    createdAt: user.createdAt,
  };
}

function createPagination(total: number, page: number, limit: number) {
  return {
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export const getStoreManagers: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const query = parseStoreManagerListQuery(request.query);
    const users = getAuthUsersCollection();
    const filter: Filter<AuthUserDocument> = { role: "STORE_MANAGER" };
    const skip = (query.page - 1) * query.limit;

    const [total, storeManagerDocuments] = await Promise.all([
      users.countDocuments(filter),
      users
        .find(filter, {
          projection: {
            _id: 1,
            name: 1,
            email: 1,
            image: 1,
            isActive: 1,
            createdAt: 1,
          },
        })
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
    ]);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data: storeManagerDocuments.map(toStoreManagerProfile),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

async function updateStoreManagerActivation(
  request: Request,
  response: Response,
  isActive: boolean,
): Promise<void> {
  const authenticatedUserId = getAuthenticatedUserId(response);
  const storeManagerId = parseStoreManagerId(request.params.id);
  assertEmptyRequestBody(request.body);

  const users = getAuthUsersCollection();
  const existingUser = await users.findOne({ _id: storeManagerId });

  if (!existingUser) {
    throw new HttpError(404, "User not found.");
  }

  if (existingUser._id.equals(authenticatedUserId)) {
    throw new HttpError(
      403,
      "Administrators cannot modify their own account through this endpoint.",
    );
  }

  if (existingUser.role !== "STORE_MANAGER") {
    throw new HttpError(
      403,
      "Only STORE_MANAGER accounts can be activated or deactivated.",
    );
  }

  const alreadyInTargetState = (existingUser.isActive !== false) === isActive;
  let storeManager = existingUser;

  if (!alreadyInTargetState) {
    const updatedUser = await users.findOneAndUpdate(
      { _id: storeManagerId, role: "STORE_MANAGER" },
      {
        $set: {
          isActive,
          updatedAt: new Date(),
        },
      },
      {
        returnDocument: "after",
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          image: 1,
          isActive: 1,
          createdAt: 1,
        },
      },
    );

    if (!updatedUser) {
      const currentUser = await users.findOne({ _id: storeManagerId });

      if (!currentUser) {
        throw new HttpError(404, "User not found.");
      }

      throw new HttpError(
        403,
        "Only STORE_MANAGER accounts can be activated or deactivated.",
      );
    }

    storeManager = updatedUser;
  }

  if (!isActive) {
    await getDb()
      .collection(AUTH_SESSION_COLLECTION)
      .deleteMany({
        $or: [
          { userId: storeManagerId },
          { userId: storeManagerId.toHexString() },
        ],
      });
  }

  const message = isActive
    ? alreadyInTargetState
      ? "Store manager account is already active."
      : "Store manager account activated successfully."
    : alreadyInTargetState
      ? "Store manager account is already deactivated."
      : "Store manager account deactivated successfully.";

  response.status(200).json({
    status: "success",
    message,
    data: toStoreManagerProfile(storeManager),
  });
}

export const activateStoreManager: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    await updateStoreManagerActivation(request, response, true);
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const deactivateStoreManager: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    await updateStoreManagerActivation(request, response, false);
  } catch (error) {
    next(mapMongoError(error));
  }
};
