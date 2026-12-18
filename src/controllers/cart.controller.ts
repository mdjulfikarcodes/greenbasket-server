import type { RequestHandler, Response } from "express";
import { ObjectId } from "mongodb";

import {
  getCartsCollection,
  getProductsCollection,
  getStoresCollection,
} from "../models/index.js";
import type { Cart, CartDocument } from "../types/cart.types.js";
import type { ProductDocument } from "../types/product.types.js";
import type { StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import {
  assertEmptyRequestBody,
  assertNoQueryParameters,
  parseAddCartItemInput,
  parseCartProductId,
  parseUpdateCartItemInput,
} from "../validations/cart.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

interface CartItemResponse {
  productId: string;
  productName: string;
  imageUrl: string;
  storeId: string;
  storeName: string;
  unitPrice: number;
  unit: string;
  quantity: number;
  stockQuantity: number;
  subtotal: number;
}

interface CartResponse {
  _id: string | null;
  customerId: string;
  items: CartItemResponse[];
  totalQuantity: number;
  subtotal: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

function getAuthenticatedCustomerId(response: Response): ObjectId {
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

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function buildCartResponse(
  cart: CartDocument | null,
  customerId: ObjectId,
): Promise<CartResponse> {
  if (!cart || cart.items.length === 0) {
    return {
      _id: cart ? cart._id.toHexString() : null,
      customerId: customerId.toHexString(),
      items: [],
      totalQuantity: 0,
      subtotal: 0,
      createdAt: cart ? cart.createdAt : null,
      updatedAt: cart ? cart.updatedAt : null,
    };
  }

  const productIds = [
    ...new Map(
      cart.items.map((item) => [
        item.productId.toHexString(),
        item.productId,
      ]),
    ).values(),
  ];

  const products = await getProductsCollection()
    .find({ _id: { $in: productIds } })
    .toArray();

  const storeIds = [
    ...new Map(
      products.map((product) => [
        product.storeId.toHexString(),
        product.storeId,
      ]),
    ).values(),
  ];

  const stores =
    storeIds.length === 0
      ? []
      : await getStoresCollection()
          .find({ _id: { $in: storeIds } })
          .toArray();

  const productsById = new Map(
    products.map((product) => [product._id.toHexString(), product]),
  );
  const storesById = new Map(
    stores.map((store) => [store._id.toHexString(), store]),
  );

  const items: CartItemResponse[] = [];
  let totalQuantity = 0;
  let subtotal = 0;

  for (const item of cart.items) {
    const product = productsById.get(item.productId.toHexString());

    if (!product) {
      continue;
    }

    const store = storesById.get(product.storeId.toHexString());

    if (!store || store.isActive !== true) {
      continue;
    }

    const unitPrice = product.discountedPrice ?? product.regularPrice;
    const itemSubtotal = roundMoney(unitPrice * item.quantity);

    items.push({
      productId: product._id.toHexString(),
      productName: product.productName,
      imageUrl: product.imageUrl,
      storeId: store._id.toHexString(),
      storeName: store.storeName,
      unitPrice,
      unit: product.unit,
      quantity: item.quantity,
      stockQuantity: product.stockQuantity,
      subtotal: itemSubtotal,
    });
    totalQuantity += item.quantity;
    subtotal = roundMoney(subtotal + itemSubtotal);
  }

  return {
    _id: cart._id.toHexString(),
    customerId: customerId.toHexString(),
    items,
    totalQuantity,
    subtotal,
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
  };
}

async function getAvailableProduct(
  productId: ObjectId,
): Promise<{ product: ProductDocument; store: StoreDocument }> {
  const product = await getProductsCollection().findOne({ _id: productId });

  if (!product) {
    throw new HttpError(404, "Product not found.");
  }

  const store = await getStoresCollection().findOne({
    _id: product.storeId,
  });

  if (!store || store.isActive !== true) {
    throw new HttpError(
      404,
      "Product is not available because its store is inactive.",
    );
  }

  return { product, store };
}

function assertSufficientStock(
  product: ProductDocument,
  requestedQuantity: number,
): void {
  const availableStock =
    Number.isInteger(product.stockQuantity) && product.stockQuantity > 0
      ? product.stockQuantity
      : 0;

  if (availableStock === 0) {
    throw new HttpError(409, "Product is out of stock.");
  }

  if (requestedQuantity > availableStock) {
    throw new HttpError(
      409,
      `Insufficient stock. Only ${availableStock} unit(s) available.`,
    );
  }
}

export const getCart: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const cart = await getCartsCollection().findOne({ customerId });
    const data = await buildCartResponse(cart, customerId);

    response.status(200).json({
      status: "success",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const addCartItem: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const input = parseAddCartItemInput(request.body);
    const { product } = await getAvailableProduct(input.productId);
    const carts = getCartsCollection();
    const existingCart = await carts.findOne({ customerId });
    const existingItem = existingCart?.items.find((item) =>
      item.productId.equals(input.productId),
    );
    const nextQuantity = (existingItem?.quantity ?? 0) + input.quantity;

    if (!Number.isSafeInteger(nextQuantity)) {
      throw new HttpError(400, "quantity is too large.");
    }

    assertSufficientStock(product, nextQuantity);

    const now = new Date();
    let savedCart: CartDocument;

    if (!existingCart) {
      const cart: Cart = {
        customerId,
        items: [
          {
            productId: input.productId,
            quantity: input.quantity,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      const insertion = await carts.insertOne(cart);
      savedCart = { ...cart, _id: insertion.insertedId };
    } else {
      const nextItems = existingCart.items.map((item) =>
        item.productId.equals(input.productId)
          ? { ...item, quantity: nextQuantity }
          : item,
      );

      if (!existingItem) {
        nextItems.push({
          productId: input.productId,
          quantity: input.quantity,
        });
      }

      const updatedCart = await carts.findOneAndUpdate(
        { _id: existingCart._id, customerId },
        { $set: { items: nextItems, updatedAt: now } },
        { returnDocument: "after" },
      );

      if (!updatedCart) {
        throw new HttpError(409, "Cart could not be updated. Please try again.");
      }

      savedCart = updatedCart;
    }

    const data = await buildCartResponse(savedCart, customerId);

    response.status(201).json({
      status: "success",
      message: "Product added to cart successfully.",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const updateCartItem: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const productId = parseCartProductId(request.params.productId);
    const input = parseUpdateCartItemInput(request.body);
    const carts = getCartsCollection();
    const cart = await carts.findOne({ customerId });
    const existingItem = cart?.items.find((item) =>
      item.productId.equals(productId),
    );

    if (!cart || !existingItem) {
      throw new HttpError(404, "Cart item not found.");
    }

    const { product } = await getAvailableProduct(productId);
    assertSufficientStock(product, input.quantity);

    const now = new Date();
    const nextItems = cart.items.map((item) =>
      item.productId.equals(productId)
        ? { ...item, quantity: input.quantity }
        : item,
    );

    const updatedCart = await carts.findOneAndUpdate(
      { _id: cart._id, customerId },
      { $set: { items: nextItems, updatedAt: now } },
      { returnDocument: "after" },
    );

    if (!updatedCart) {
      throw new HttpError(404, "Cart item not found.");
    }

    const data = await buildCartResponse(updatedCart, customerId);

    response.status(200).json({
      status: "success",
      message: "Cart item quantity updated successfully.",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const removeCartItem: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    assertEmptyRequestBody(request.body);
    const productId = parseCartProductId(request.params.productId);
    const carts = getCartsCollection();
    const cart = await carts.findOne({ customerId });
    const existingItem = cart?.items.find((item) =>
      item.productId.equals(productId),
    );

    if (!cart || !existingItem) {
      throw new HttpError(404, "Cart item not found.");
    }

    const now = new Date();
    const nextItems = cart.items.filter(
      (item) => !item.productId.equals(productId),
    );
    const updatedCart = await carts.findOneAndUpdate(
      { _id: cart._id, customerId },
      { $set: { items: nextItems, updatedAt: now } },
      { returnDocument: "after" },
    );

    if (!updatedCart) {
      throw new HttpError(404, "Cart item not found.");
    }

    const data = await buildCartResponse(updatedCart, customerId);

    response.status(200).json({
      status: "success",
      message: "Cart item removed successfully.",
      data,
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
