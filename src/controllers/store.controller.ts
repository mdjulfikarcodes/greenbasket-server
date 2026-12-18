import type { RequestHandler } from "express";
import { ObjectId } from "mongodb";

import { getDb } from "../config/db.js";
import {
  getOrdersCollection,
  getProductsCollection,
  getStoresCollection,
} from "../models/index.js";
import type { Store, StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import {
  parseCreateStoreInput,
  parseStoreId,
  parseStoreListQuery,
  parseUpdateStoreInput,
} from "../validations/store.validation.js";

const AUTH_USER_COLLECTION = "user";

const AUTH_USER_PROJECTION = {
  _id: 1,
  name: 1,
  email: 1,
  image: 1,
  role: 1,
  isActive: 1,
  createdAt: 1,
} as const;

interface AuthUserDocument {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  createdAt: Date;
}

interface StoreManagerProfile {
  _id: string;
  name: string;
  email: string;
  image: string | null;
  isActive: boolean;
  createdAt: Date;
}

interface StoreResponse {
  _id: string;
  storeName: string;
  description: string;
  address: string;
  contactNumber: string;
  email: string | null;
  storeManagerId: string;
  storeManager: StoreManagerProfile | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function getAuthUsersCollection() {
  return getDb().collection<AuthUserDocument>(AUTH_USER_COLLECTION);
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

function toStoreResponse(
  store: StoreDocument,
  storeManager: AuthUserDocument | null,
): StoreResponse {
  return {
    _id: store._id.toHexString(),
    storeName: store.storeName,
    description: store.description,
    address: store.address,
    contactNumber: store.contactNumber,
    email:
      typeof store.email === "string" && store.email.length > 0
        ? store.email
        : null,
    storeManagerId: store.storeManagerId.toHexString(),
    storeManager: storeManager
      ? toStoreManagerProfile(storeManager)
      : null,
    isActive: store.isActive === true,
    createdAt: store.createdAt,
    updatedAt: store.updatedAt,
  };
}

async function populateStores(
  stores: StoreDocument[],
): Promise<StoreResponse[]> {
  if (stores.length === 0) {
    return [];
  }

  const storeManagerIds = [
    ...new Map(
      stores.map((store) => [
        store.storeManagerId.toHexString(),
        store.storeManagerId,
      ]),
    ).values(),
  ];

  const storeManagers = await getAuthUsersCollection()
    .find(
      {
        _id: { $in: storeManagerIds },
        role: "STORE_MANAGER",
      },
      { projection: AUTH_USER_PROJECTION },
    )
    .toArray();

  const storeManagersById = new Map(
    storeManagers.map((manager) => [manager._id.toHexString(), manager]),
  );

  return stores.map((store) =>
    toStoreResponse(
      store,
      storeManagersById.get(store.storeManagerId.toHexString()) ?? null,
    ),
  );
}

async function getAssignableStoreManager(
  storeManagerId: ObjectId,
): Promise<AuthUserDocument> {
  const user = await getAuthUsersCollection().findOne(
    { _id: storeManagerId },
    { projection: AUTH_USER_PROJECTION },
  );

  if (!user) {
    throw new HttpError(404, "Store manager not found.");
  }

  if (user.role !== "STORE_MANAGER") {
    throw new HttpError(
      400,
      "The assigned user must have the STORE_MANAGER role.",
    );
  }

  if (user.isActive === false) {
    throw new HttpError(
      400,
      "The assigned store manager account is inactive.",
    );
  }

  return user;
}

function createPagination(total: number, page: number, limit: number) {
  return {
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export const getStores: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const query = parseStoreListQuery(request.query);
    const stores = getStoresCollection();
    const skip = (query.page - 1) * query.limit;

    const [total, storeDocuments] = await Promise.all([
      stores.countDocuments({}),
      stores
        .find({})
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
    ]);

    const data = await populateStores(storeDocuments);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getStoreById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const storeId = parseStoreId(request.params.id);
    const store = await getStoresCollection().findOne({ _id: storeId });

    if (!store) {
      throw new HttpError(404, "Store not found.");
    }

    const [data] = await populateStores([store]);

    response.status(200).json({
      status: "success",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const createStore: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const input = parseCreateStoreInput(request.body);
    const storeManager = await getAssignableStoreManager(
      input.storeManagerId,
    );

    const now = new Date();
    const store: StoreDocument = {
      _id: new ObjectId(),
      storeName: input.storeName,
      description: input.description,
      address: input.address,
      contactNumber: input.contactNumber,
      ...(input.email !== undefined ? { email: input.email } : {}),
      storeManagerId: input.storeManagerId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await getStoresCollection().insertOne(store);

    response.status(201).json({
      status: "success",
      message: "Store created successfully.",
      data: toStoreResponse(store, storeManager),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const updateStore: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const storeId = parseStoreId(request.params.id);
    const input = parseUpdateStoreInput(request.body);
    const stores = getStoresCollection();
    const existingStore = await stores.findOne({ _id: storeId });

    if (!existingStore) {
      throw new HttpError(404, "Store not found.");
    }

    const nextStoreManagerId = input.storeManagerId;
    const managerChanged =
      nextStoreManagerId !== undefined &&
      !nextStoreManagerId.equals(existingStore.storeManagerId);

    if (managerChanged && nextStoreManagerId) {
      await getAssignableStoreManager(nextStoreManagerId);
    }

    const now = new Date();
    const updateFields: Partial<Store> = {
      ...input,
      updatedAt: now,
    };

    const updatedStore = await stores.findOneAndUpdate(
      { _id: storeId },
      { $set: updateFields },
      { returnDocument: "after" },
    );

    if (!updatedStore) {
      throw new HttpError(404, "Store not found.");
    }

    if (managerChanged && nextStoreManagerId) {
      await getProductsCollection().updateMany(
        { storeId },
        {
          $set: {
            storeManagerId: nextStoreManagerId,
            updatedAt: now,
          },
        },
      );
    }

    const [data] = await populateStores([updatedStore]);

    response.status(200).json({
      status: "success",
      message: "Store updated successfully.",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const deleteStore: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const storeId = parseStoreId(request.params.id);
    const stores = getStoresCollection();
    const existingStore = await stores.findOne(
      { _id: storeId },
      { projection: { _id: 1 } },
    );

    if (!existingStore) {
      throw new HttpError(404, "Store not found.");
    }

    const [referencedProduct, referencedOrder] = await Promise.all([
      getProductsCollection().findOne(
        { storeId },
        { projection: { _id: 1 } },
      ),
      getOrdersCollection().findOne(
        { storeId },
        { projection: { _id: 1 } },
      ),
    ]);

    if (referencedProduct) {
      throw new HttpError(
        409,
        "Store cannot be deleted because it is referenced by existing products.",
      );
    }

    if (referencedOrder) {
      throw new HttpError(
        409,
        "Store cannot be deleted because it is referenced by existing orders.",
      );
    }

    const deletion = await stores.deleteOne({ _id: storeId });

    if (deletion.deletedCount === 0) {
      throw new HttpError(404, "Store not found.");
    }

    response.status(200).json({
      status: "success",
      message: "Store deleted successfully.",
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
