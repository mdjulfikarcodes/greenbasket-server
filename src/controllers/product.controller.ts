import type { RequestHandler, Response } from "express";
import { ObjectId, type Filter } from "mongodb";

import {
  getCategoriesCollection,
  getProductsCollection,
  getStoresCollection,
} from "../models/index.js";
import type { Product, ProductDocument } from "../types/product.types.js";
import type { StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import {
  parseCreateProductInput,
  parseProductId,
  parseProductListQuery,
  parseUpdateProductInput,
  type CreateProductInput,
  type ProductListQuery,
  type ProductSort,
  type UpdateProductInput,
} from "../validations/product.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const EFFECTIVE_PRICE_EXPRESSION = {
  $ifNull: ["$discountedPrice", "$regularPrice"],
};

type AuthenticatedProductManager =
  | { role: "ADMIN" }
  | { role: "STORE_MANAGER"; userId: ObjectId };

function getAuthenticatedProductManager(
  response: Response,
): AuthenticatedProductManager {
  const user = response.locals.user as
    | { id?: unknown; role?: unknown }
    | undefined;

  if (!user) {
    throw new HttpError(401, "Authentication is required.");
  }

  if (user.role === "ADMIN") {
    return { role: "ADMIN" };
  }

  if (user.role !== "STORE_MANAGER") {
    throw new HttpError(
      403,
      "Only ADMIN and STORE_MANAGER users can manage products.",
    );
  }

  const rawUserId = user.id;
  let userId: ObjectId;

  if (rawUserId instanceof ObjectId) {
    userId = rawUserId;
  } else if (
    typeof rawUserId === "string" &&
    OBJECT_ID_PATTERN.test(rawUserId) &&
    ObjectId.isValid(rawUserId)
  ) {
    userId = new ObjectId(rawUserId);
  } else {
    throw new HttpError(403, "Unable to resolve the store manager account.");
  }

  return { role: "STORE_MANAGER", userId };
}

async function resolveAssignedStore(
  storeManagerId: ObjectId,
): Promise<StoreDocument> {
  const store = await getStoresCollection().findOne(
    { storeManagerId },
    { sort: { _id: 1 } },
  );

  if (!store) {
    throw new HttpError(
      403,
      "No store is assigned to this store manager account.",
    );
  }

  return store;
}

async function findStoreOrThrow(storeId: ObjectId): Promise<StoreDocument> {
  const store = await getStoresCollection().findOne({ _id: storeId });

  if (!store) {
    throw new HttpError(404, "Store not found.");
  }

  return store;
}

async function ensureCategoryExists(categoryId: ObjectId): Promise<void> {
  const category = await getCategoriesCollection().findOne(
    { _id: categoryId },
    { projection: { _id: 1 } },
  );

  if (!category) {
    throw new HttpError(404, "Category not found.");
  }
}

function createPagination(total: number, page: number, limit: number) {
  return {
    total,
    page,
    limit,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildProductSort(sort: ProductSort): Record<string, 1 | -1> {
  if (sort === "price_asc") {
    return { effectivePrice: 1, _id: 1 };
  }

  if (sort === "price_desc") {
    return { effectivePrice: -1, _id: 1 };
  }

  return { createdAt: -1, _id: 1 };
}

function buildProductFilter(
  query: ProductListQuery,
  activeStoreIds: ObjectId[],
): Filter<Product> {
  const filter: Filter<Product> = {
    storeId: query.storeId ?? { $in: activeStoreIds },
  };

  if (query.categoryId) {
    filter.categoryId = query.categoryId;
  }

  if (query.availability === "in_stock") {
    filter.stockQuantity = { $gt: 0 };
  } else if (query.availability === "out_of_stock") {
    filter.stockQuantity = 0;
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    const priceExpressions: Record<string, unknown>[] = [];

    if (query.minPrice !== undefined) {
      priceExpressions.push({
        $gte: [EFFECTIVE_PRICE_EXPRESSION, query.minPrice],
      });
    }

    if (query.maxPrice !== undefined) {
      priceExpressions.push({
        $lte: [EFFECTIVE_PRICE_EXPRESSION, query.maxPrice],
      });
    }

    filter.$expr =
      priceExpressions.length === 1
        ? priceExpressions[0]
        : { $and: priceExpressions };
  }

  if (query.search) {
    filter.productName = {
      $regex: escapeRegexLiteral(query.search),
      $options: "i",
    };
  }

  return filter;
}

async function populateProducts(products: ProductDocument[]) {
  if (products.length === 0) {
    return [];
  }

  const categoryIds = [
    ...new Map(
      products.map((product) => [
        product.categoryId.toHexString(),
        product.categoryId,
      ]),
    ).values(),
  ];
  const storeIds = [
    ...new Map(
      products.map((product) => [
        product.storeId.toHexString(),
        product.storeId,
      ]),
    ).values(),
  ];

  const [categories, stores] = await Promise.all([
    getCategoriesCollection().find({ _id: { $in: categoryIds } }).toArray(),
    getStoresCollection().find({ _id: { $in: storeIds } }).toArray(),
  ]);

  const categoriesById = new Map(
    categories.map((category) => [category._id.toHexString(), category]),
  );
  const storesById = new Map(
    stores.map((store) => [store._id.toHexString(), store]),
  );

  return products.map((product) => ({
    ...product,
    category: categoriesById.get(product.categoryId.toHexString()) ?? null,
    store: storesById.get(product.storeId.toHexString()) ?? null,
  }));
}

export const getProducts: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const query = parseProductListQuery(request.query);
    const activeStores = await getStoresCollection()
      .find({ isActive: true }, { projection: { _id: 1 } })
      .toArray();
    const activeStoreIds = activeStores.map((store) => store._id);

    if (
      activeStoreIds.length === 0 ||
      (query.storeId &&
        !activeStoreIds.some((storeId) => storeId.equals(query.storeId!)))
    ) {
      response.status(200).json({
        status: "success",
        pagination: createPagination(0, query.page, query.limit),
        data: [],
      });
      return;
    }

    const filter = buildProductFilter(query, activeStoreIds);
    const products = getProductsCollection();
    const skip = (query.page - 1) * query.limit;
    const productDocumentsPromise =
      query.sort === "newest"
        ? products
            .find(filter)
            .sort(buildProductSort(query.sort))
            .skip(skip)
            .limit(query.limit)
            .toArray()
        : products
            .aggregate<ProductDocument>([
              { $match: filter },
              {
                $addFields: {
                  effectivePrice: EFFECTIVE_PRICE_EXPRESSION,
                },
              },
              { $sort: buildProductSort(query.sort) },
              { $skip: skip },
              { $limit: query.limit },
              { $project: { effectivePrice: 0 } },
            ])
            .toArray();

    const [total, productDocuments] = await Promise.all([
      products.countDocuments(filter),
      productDocumentsPromise,
    ]);

    const data = await populateProducts(productDocuments);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getProductById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const productId = parseProductId(request.params.id);
    const product = await getProductsCollection().findOne({ _id: productId });

    if (!product) {
      throw new HttpError(404, "Product not found.");
    }

    const [store, category] = await Promise.all([
      getStoresCollection().findOne({ _id: product.storeId }),
      getCategoriesCollection().findOne({ _id: product.categoryId }),
    ]);

    if (!store || !store.isActive) {
      throw new HttpError(404, "Product not found.");
    }

    response.status(200).json({
      status: "success",
      data: {
        ...product,
        category: category ?? null,
        store,
      },
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const createProduct: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const manager = getAuthenticatedProductManager(response);
    let input: CreateProductInput;
    let store: StoreDocument;

    if (manager.role === "STORE_MANAGER") {
      const assignedStore = await resolveAssignedStore(manager.userId);
      input = parseCreateProductInput(request.body, {
        storeIdRequired: false,
      });

      if (input.storeId && !input.storeId.equals(assignedStore._id)) {
        throw new HttpError(
          403,
          "Store managers can only create products for their assigned store.",
        );
      }

      store = assignedStore;
    } else {
      input = parseCreateProductInput(request.body, {
        storeIdRequired: true,
      });

      if (!input.storeId) {
        throw new HttpError(400, "storeId is required.");
      }

      store = await findStoreOrThrow(input.storeId);
    }

    await ensureCategoryExists(input.categoryId);

    const now = new Date();
    const product: ProductDocument = {
      _id: new ObjectId(),
      productName: input.productName,
      description: input.description,
      imageUrl: input.imageUrl,
      categoryId: input.categoryId,
      storeId: store._id,
      storeManagerId: store.storeManagerId,
      regularPrice: input.regularPrice,
      ...(input.discountedPrice !== undefined
        ? { discountedPrice: input.discountedPrice }
        : {}),
      unit: input.unit,
      stockQuantity: input.stockQuantity,
      createdAt: now,
      updatedAt: now,
    };

    await getProductsCollection().insertOne(product);

    response.status(201).json({
      status: "success",
      message: "Product created successfully.",
      data: product,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const updateProduct: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const manager = getAuthenticatedProductManager(response);
    const productId = parseProductId(request.params.id);
    const products = getProductsCollection();
    const existingProduct = await products.findOne({ _id: productId });

    if (!existingProduct) {
      throw new HttpError(404, "Product not found.");
    }

    let input: UpdateProductInput;
    let updateFilter: Filter<Product> = { _id: productId };
    let nextStoreManagerId: ObjectId | undefined;

    if (manager.role === "STORE_MANAGER") {
      const assignedStore = await resolveAssignedStore(manager.userId);

      if (!existingProduct.storeId.equals(assignedStore._id)) {
        throw new HttpError(
          403,
          "You do not have permission to update products for another store.",
        );
      }

      input = parseUpdateProductInput(request.body);

      if (input.storeId && !input.storeId.equals(assignedStore._id)) {
        throw new HttpError(
          403,
          "Store managers cannot move products to another store.",
        );
      }

      updateFilter = {
        _id: productId,
        storeId: assignedStore._id,
      };
    } else {
      input = parseUpdateProductInput(request.body);

      if (input.storeId) {
        const targetStore = await findStoreOrThrow(input.storeId);
        nextStoreManagerId = targetStore.storeManagerId;
      }
    }

    if (input.categoryId) {
      await ensureCategoryExists(input.categoryId);
    }

    const nextRegularPrice =
      input.regularPrice ?? existingProduct.regularPrice;
    const nextDiscountedPrice =
      input.discountedPrice !== undefined
        ? input.discountedPrice
        : existingProduct.discountedPrice;

    if (
      nextDiscountedPrice !== undefined &&
      (nextDiscountedPrice <= 0 ||
        nextDiscountedPrice >= nextRegularPrice)
    ) {
      throw new HttpError(
        400,
        "discountedPrice must be positive and lower than regularPrice.",
      );
    }

    const updateFields: Partial<Product> = {
      ...input,
      updatedAt: new Date(),
    };

    if (nextStoreManagerId !== undefined) {
      updateFields.storeManagerId = nextStoreManagerId;
    }

    const updatedProduct = await products.findOneAndUpdate(
      updateFilter,
      { $set: updateFields },
      { returnDocument: "after" },
    );

    if (!updatedProduct) {
      throw new HttpError(404, "Product not found.");
    }

    response.status(200).json({
      status: "success",
      message: "Product updated successfully.",
      data: updatedProduct,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const deleteProduct: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const manager = getAuthenticatedProductManager(response);
    const productId = parseProductId(request.params.id);
    const products = getProductsCollection();
    const existingProduct = await products.findOne(
      { _id: productId },
      { projection: { _id: 1, storeId: 1 } },
    );

    if (!existingProduct) {
      throw new HttpError(404, "Product not found.");
    }

    let deleteFilter: Filter<Product> = { _id: productId };

    if (manager.role === "STORE_MANAGER") {
      const assignedStore = await resolveAssignedStore(manager.userId);

      if (!existingProduct.storeId.equals(assignedStore._id)) {
        throw new HttpError(
          403,
          "You do not have permission to delete products for another store.",
        );
      }

      deleteFilter = {
        _id: productId,
        storeId: assignedStore._id,
      };
    }

    const deletion = await products.deleteOne(deleteFilter);

    if (deletion.deletedCount === 0) {
      throw new HttpError(404, "Product not found.");
    }

    response.status(200).json({
      status: "success",
      message: "Product deleted successfully.",
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
