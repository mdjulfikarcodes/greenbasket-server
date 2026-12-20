import { randomBytes } from "node:crypto";

import type { RequestHandler, Response } from "express";
import { MongoServerError, ObjectId, type ClientSession } from "mongodb";

import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from "../constants/domain.js";
import {
  getCartsCollection,
  getOrdersCollection,
  getProductsCollection,
  getStoresCollection,
} from "../models/index.js";
import type { CartDocument } from "../types/cart.types.js";
import type {
  OrderDocument,
  OrderItem,
} from "../types/order.types.js";
import type { ProductDocument } from "../types/product.types.js";
import type { StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { runWithTransaction } from "../utils/mongo-transaction.js";
import {
  assertEmptyRequestBody,
  assertNoQueryParameters,
} from "../validations/cart.validation.js";
import {
  parseCreateOrderInput,
  parseOrderId,
  parseOrderListQuery,
  parseUpdateOrderStatusInput,
  type CreateOrderInput,
} from "../validations/order.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const ORDER_NUMBER_ATTEMPTS = 5;

const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

interface OrderResponse {
  _id: string;
  orderNumber: string;
  customerId: string;
  storeId: string;
  storeManagerId: string;
  items: Array<{
    productId: string;
    name: string;
    imageUrl: string;
    price: number;
    unit: string;
    quantity: number;
  }>;
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  totalPayable: number;
  deliveryInfo: {
    customerName: string;
    contactNumber: string;
    address: string;
  };
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  createdAt: Date;
  updatedAt: Date;
}

interface StockAdjustment {
  productId: ObjectId;
  quantity: number;
}

type OrderOwnershipScope =
  | { storeId: ObjectId; customerId?: never }
  | { customerId: ObjectId; storeId?: never };

function resolveObjectId(rawId: unknown): ObjectId | null {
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

  return null;
}

function getAuthenticatedCustomerId(response: Response): ObjectId {
  const user = response.locals.user as
    | { id?: unknown; role?: unknown }
    | undefined;

  if (!user) {
    throw new HttpError(401, "Authentication is required.");
  }

  if (user.role !== "NORMAL_USER") {
    throw new HttpError(403, "Insufficient permissions for this operation.");
  }

  const userId = resolveObjectId(user.id);

  if (!userId) {
    throw new HttpError(401, "Authentication is required.");
  }

  return userId;
}

function getAuthenticatedStoreManagerId(response: Response): ObjectId {
  const user = response.locals.user as
    | { id?: unknown; role?: unknown }
    | undefined;

  if (!user) {
    throw new HttpError(401, "Authentication is required.");
  }

  if (user.role !== "STORE_MANAGER") {
    throw new HttpError(403, "Insufficient permissions for this operation.");
  }

  const userId = resolveObjectId(user.id);

  if (!userId) {
    throw new HttpError(403, "Unable to resolve the store manager account.");
  }

  return userId;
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

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function generateOrderNumber(now: Date): string {
  const datePart = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
  ].join("");

  return `GB-${datePart}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

function toOrderResponse(order: OrderDocument): OrderResponse {
  return {
    _id: order._id.toHexString(),
    orderNumber: order.orderNumber,
    customerId: order.customerId.toHexString(),
    storeId: order.storeId.toHexString(),
    storeManagerId: order.storeManagerId.toHexString(),
    items: order.items.map((item) => ({
      productId: item.productId.toHexString(),
      name: item.name,
      imageUrl: item.imageUrl,
      price: item.price,
      unit: item.unit,
      quantity: item.quantity,
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    deliveryCharge: order.deliveryCharge,
    totalPayable: order.totalPayable,
    deliveryInfo: {
      customerName: order.deliveryInfo.customerName,
      contactNumber: order.deliveryInfo.contactNumber,
      address: order.deliveryInfo.address,
    },
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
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

function collectRequestedItems(cart: CartDocument): Array<{
  productId: ObjectId;
  quantity: number;
}> {
  const requestedByProduct = new Map<
    string,
    { productId: ObjectId; quantity: number }
  >();

  for (const item of cart.items as unknown[]) {
    if (typeof item !== "object" || item === null) {
      throw new HttpError(400, "Cart contains an invalid item.");
    }

    const cartItem = item as Partial<CartDocument["items"][number]>;

    if (!(cartItem.productId instanceof ObjectId)) {
      throw new HttpError(400, "Cart contains an invalid product reference.");
    }

    if (
      !Number.isSafeInteger(cartItem.quantity) ||
      (cartItem.quantity as number) < 1
    ) {
      throw new HttpError(400, "Cart contains an invalid item quantity.");
    }

    const productId = cartItem.productId;
    const quantity = cartItem.quantity as number;
    const key = productId.toHexString();
    const existing = requestedByProduct.get(key);
    const nextQuantity = (existing?.quantity ?? 0) + quantity;

    if (!Number.isSafeInteger(nextQuantity)) {
      throw new HttpError(400, "Cart contains an invalid item quantity.");
    }

    requestedByProduct.set(key, {
      productId,
      quantity: nextQuantity,
    });
  }

  return [...requestedByProduct.values()];
}

function assertProductStock(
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
      `Insufficient stock for "${product.productName}". Only ${availableStock} unit(s) available.`,
    );
  }
}

function getEffectiveUnitPrice(product: ProductDocument): number {
  const price = product.discountedPrice ?? product.regularPrice;

  if (
    typeof price !== "number" ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    throw new HttpError(409, "Product pricing is invalid.");
  }

  return price;
}

async function decrementProductStock(
  product: ProductDocument,
  quantity: number,
  now: Date,
  session: ClientSession | undefined,
): Promise<void> {
  const sessionOptions = session ? { session } : {};
  const products = getProductsCollection();
  const update = await products.updateOne(
    {
      _id: product._id,
      stockQuantity: { $gte: quantity },
    },
    {
      $inc: { stockQuantity: -quantity },
      $set: { updatedAt: now },
    },
    sessionOptions,
  );

  if (update.matchedCount === 1) {
    return;
  }

  const latestProduct = await products.findOne(
    { _id: product._id },
    sessionOptions,
  );

  if (!latestProduct) {
    throw new HttpError(404, "Product not found.");
  }

  assertProductStock(latestProduct, quantity);

  throw new HttpError(
    409,
    `Insufficient stock for "${product.productName}". Stock changed while placing the order. Please try again.`,
  );
}

async function restoreCompensatedStock(
  adjustments: readonly StockAdjustment[],
): Promise<void> {
  if (adjustments.length === 0) {
    return;
  }

  const products = getProductsCollection();

  for (const adjustment of [...adjustments].reverse()) {
    try {
      await products.updateOne(
        { _id: adjustment.productId },
        {
          $inc: { stockQuantity: adjustment.quantity },
          $set: { updatedAt: new Date() },
        },
      );
    } catch {
      console.error(
        "[orders] Failed to restore stock while rolling back a failed order.",
      );
    }
  }
}

function collectRestorationAdjustments(
  order: OrderDocument,
): StockAdjustment[] {
  const quantitiesByProduct = new Map<string, StockAdjustment>();

  for (const item of order.items) {
    if (
      !(item.productId instanceof ObjectId) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1
    ) {
      continue;
    }

    const key = item.productId.toHexString();
    const existing = quantitiesByProduct.get(key);
    const nextQuantity = (existing?.quantity ?? 0) + item.quantity;

    if (!Number.isSafeInteger(nextQuantity)) {
      throw new HttpError(
        409,
        "Order quantities are invalid for stock restoration.",
      );
    }

    quantitiesByProduct.set(key, {
      productId: item.productId,
      quantity: nextQuantity,
    });
  }

  return [...quantitiesByProduct.values()];
}

async function restoreOrderStock(
  order: OrderDocument,
  now: Date,
  session: ClientSession | undefined,
): Promise<void> {
  const adjustments = collectRestorationAdjustments(order);

  if (adjustments.length === 0) {
    return;
  }

  const sessionOptions = session ? { session } : {};
  const products = getProductsCollection();

  for (const adjustment of adjustments) {
    const update = await products.updateOne(
      { _id: adjustment.productId },
      {
        $inc: { stockQuantity: adjustment.quantity },
        $set: { updatedAt: now },
      },
      sessionOptions,
    );

    if (update.matchedCount !== 1) {
      console.warn(
        `[orders] Skipped stock restoration because product ${adjustment.productId.toHexString()} no longer exists.`,
      );
    }
  }
}

async function createOrderOperation(
  customerId: ObjectId,
  input: CreateOrderInput,
  session: ClientSession | undefined,
): Promise<OrderDocument> {
  const sessionOptions = session ? { session } : {};
  const carts = getCartsCollection();
  const cart = await carts.findOne({ customerId }, sessionOptions);

  if (!cart) {
    throw new HttpError(400, "Cart is empty.");
  }

  if (!Array.isArray(cart.items)) {
    throw new HttpError(400, "Cart contains invalid items.");
  }

  if (cart.items.length === 0) {
    throw new HttpError(400, "Cart is empty.");
  }

  const requestedItems = collectRequestedItems(cart);
  const productIds = requestedItems.map((item) => item.productId);
  const products = await getProductsCollection()
    .find({ _id: { $in: productIds } }, sessionOptions)
    .toArray();
  const productsById = new Map(
    products.map((product) => [product._id.toHexString(), product]),
  );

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
          .find({ _id: { $in: storeIds } }, sessionOptions)
          .toArray();
  const storesById = new Map(
    stores.map((store) => [store._id.toHexString(), store]),
  );

  const items: OrderItem[] = [];
  let selectedStore: StoreDocument | null = null;
  let subtotal = 0;

  for (const requestedItem of requestedItems) {
    const product = productsById.get(requestedItem.productId.toHexString());

    if (!product) {
      throw new HttpError(404, "Product not found.");
    }

    const store = storesById.get(product.storeId.toHexString());

    if (!store || store.isActive !== true) {
      throw new HttpError(
        404,
        "Product is not available because its store is inactive.",
      );
    }

    if (selectedStore && !selectedStore._id.equals(store._id)) {
      throw new HttpError(
        409,
        "Cart contains products from multiple stores. An order can only contain products from one store.",
      );
    }

    selectedStore ??= store;
    assertProductStock(product, requestedItem.quantity);

    const unitPrice = getEffectiveUnitPrice(product);
    const itemSubtotal = roundMoney(unitPrice * requestedItem.quantity);

    if (!Number.isFinite(itemSubtotal)) {
      throw new HttpError(409, "Product pricing is invalid.");
    }

    items.push({
      productId: product._id,
      name: product.productName,
      imageUrl: product.imageUrl,
      price: unitPrice,
      unit: product.unit,
      quantity: requestedItem.quantity,
    });
    subtotal = roundMoney(subtotal + itemSubtotal);
  }

  if (!selectedStore || items.length === 0) {
    throw new HttpError(400, "Cart is empty.");
  }

  const discount = 0;
  const deliveryCharge = 0;
  const totalPayable = roundMoney(subtotal - discount + deliveryCharge);

  if (!Number.isFinite(subtotal) || !Number.isFinite(totalPayable)) {
    throw new HttpError(409, "Order totals are invalid.");
  }

  const now = new Date();
  const order: OrderDocument = {
    _id: new ObjectId(),
    orderNumber: generateOrderNumber(now),
    customerId,
    storeId: selectedStore._id,
    storeManagerId: selectedStore.storeManagerId,
    items,
    subtotal,
    discount,
    deliveryCharge,
    totalPayable,
    deliveryInfo: {
      customerName: input.deliveryInfo.customerName,
      contactNumber: input.deliveryInfo.contactNumber,
      address: input.deliveryInfo.address,
    },
    paymentMethod: input.paymentMethod,
    paymentStatus: "PENDING",
    orderStatus: "PENDING",
    createdAt: now,
    updatedAt: now,
  };

  const orders = getOrdersCollection();
  const decrementedStock: StockAdjustment[] = [];
  let orderInserted = false;

  try {
    for (const item of order.items) {
      const product = productsById.get(item.productId.toHexString());

      if (!product) {
        throw new HttpError(404, "Product not found.");
      }

      await decrementProductStock(product, item.quantity, now, session);
      decrementedStock.push({
        productId: product._id,
        quantity: item.quantity,
      });
    }

    await orders.insertOne(order, sessionOptions);
    orderInserted = true;

    const clearance = await carts.updateOne(
      {
        _id: cart._id,
        customerId,
        updatedAt: cart.updatedAt,
      },
      {
        $set: {
          items: [],
          updatedAt: now,
        },
      },
      sessionOptions,
    );

    if (clearance.matchedCount !== 1) {
      throw new HttpError(
        409,
        "Cart changed while placing the order. Please try again.",
      );
    }

    return order;
  } catch (error) {
    if (!session) {
      if (orderInserted) {
        try {
          await orders.deleteOne({ _id: order._id });
        } catch {
          console.error(
            "[orders] Failed to clean up an order after a failed stock update.",
          );
        }
      }

      await restoreCompensatedStock(decrementedStock);
    }

    throw error;
  }
}

async function createOrderWithUniqueNumber(
  customerId: ObjectId,
  input: CreateOrderInput,
): Promise<OrderDocument> {
  for (let attempt = 0; attempt < ORDER_NUMBER_ATTEMPTS; attempt += 1) {
    try {
      return await runWithTransaction((session) =>
        createOrderOperation(customerId, input, session),
      );
    } catch (error) {
      if (
        error instanceof MongoServerError &&
        error.code === 11000 &&
        attempt < ORDER_NUMBER_ATTEMPTS - 1
      ) {
        continue;
      }

      throw error;
    }
  }

  throw new HttpError(
    409,
    "Unable to create an order with a unique order number. Please try again.",
  );
}

function assertAllowedTransition(
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
): void {
  if (!ALLOWED_ORDER_STATUS_TRANSITIONS[currentStatus].includes(nextStatus)) {
    throw new HttpError(
      409,
      `Invalid order status transition from ${currentStatus} to ${nextStatus}.`,
    );
  }
}

async function cancelOrderWithStockRestoration(
  orderId: ObjectId,
  ownership: OrderOwnershipScope,
  previousStatus: OrderStatus,
): Promise<OrderDocument | null> {
  return runWithTransaction(async (session) => {
    const sessionOptions = session ? { session } : {};
    const now = new Date();
    const orders = getOrdersCollection();
    const updatedOrder = await orders.findOneAndUpdate(
      {
        _id: orderId,
        ...ownership,
        orderStatus: previousStatus,
      },
      {
        $set: {
          orderStatus: "CANCELLED",
          updatedAt: now,
        },
      },
      {
        ...sessionOptions,
        returnDocument: "after",
      },
    );

    if (!updatedOrder) {
      return null;
    }

    await restoreOrderStock(updatedOrder, now, session);
    return updatedOrder;
  });
}

function parseCustomerOrderId(rawId: unknown): ObjectId {
  try {
    return parseOrderId(rawId);
  } catch (error) {
    if (error instanceof HttpError && error.status === 400) {
      throw new HttpError(404, "Order not found.");
    }

    throw error;
  }
}

export const createOrder: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const input = parseCreateOrderInput(request.body);
    const order = await createOrderWithUniqueNumber(customerId, input);

    response.status(201).json({
      status: "success",
      message: "Order created successfully.",
      data: toOrderResponse(order),
    });
  } catch (error) {
    next(
      mapMongoError(
        error,
        "Unable to create an order with a unique order number. Please try again.",
      ),
    );
  }
};

export const getCustomerOrders: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const customerId = getAuthenticatedCustomerId(response);
    const query = parseOrderListQuery(request.query);
    const orders = getOrdersCollection();
    const filter = { customerId };
    const skip = (query.page - 1) * query.limit;

    const [total, orderDocuments] = await Promise.all([
      orders.countDocuments(filter),
      orders
        .find(filter)
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
    ]);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data: orderDocuments.map(toOrderResponse),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getCustomerOrderById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const orderId = parseCustomerOrderId(request.params.id);
    const order = await getOrdersCollection().findOne({
      _id: orderId,
      customerId,
    });

    if (!order) {
      throw new HttpError(404, "Order not found.");
    }

    response.status(200).json({
      status: "success",
      data: toOrderResponse(order),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const cancelCustomerOrder: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    assertEmptyRequestBody(request.body);
    const orderId = parseCustomerOrderId(request.params.id);
    const orders = getOrdersCollection();
    const existingOrder = await orders.findOne({
      _id: orderId,
      customerId,
    });

    if (!existingOrder) {
      throw new HttpError(404, "Order not found.");
    }

    assertAllowedTransition(existingOrder.orderStatus, "CANCELLED");

    const updatedOrder = await cancelOrderWithStockRestoration(
      orderId,
      { customerId },
      existingOrder.orderStatus,
    );

    if (!updatedOrder) {
      const latestOrder = await orders.findOne({ _id: orderId });

      if (!latestOrder || !latestOrder.customerId.equals(customerId)) {
        throw new HttpError(404, "Order not found.");
      }

      throw new HttpError(
        409,
        "Order status changed while cancelling. Please refresh and try again.",
      );
    }

    response.status(200).json({
      status: "success",
      message: "Order cancelled successfully.",
      data: toOrderResponse(updatedOrder),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getStoreManagerOrders: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const storeManagerId = getAuthenticatedStoreManagerId(response);
    const query = parseOrderListQuery(request.query);
    const store = await resolveAssignedStore(storeManagerId);
    const orders = getOrdersCollection();
    const filter = { storeId: store._id };
    const skip = (query.page - 1) * query.limit;

    const [total, orderDocuments] = await Promise.all([
      orders.countDocuments(filter),
      orders
        .find(filter)
        .sort({ createdAt: -1, _id: 1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
    ]);

    response.status(200).json({
      status: "success",
      pagination: createPagination(total, query.page, query.limit),
      data: orderDocuments.map(toOrderResponse),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getStoreManagerOrderById: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const storeManagerId = getAuthenticatedStoreManagerId(response);
    const orderId = parseOrderId(request.params.id);
    const store = await resolveAssignedStore(storeManagerId);
    const order = await getOrdersCollection().findOne({ _id: orderId });

    if (!order) {
      throw new HttpError(404, "Order not found.");
    }

    if (!order.storeId.equals(store._id)) {
      throw new HttpError(
        403,
        "You do not have permission to access orders for another store.",
      );
    }

    response.status(200).json({
      status: "success",
      data: toOrderResponse(order),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const updateStoreManagerOrderStatus: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const storeManagerId = getAuthenticatedStoreManagerId(response);
    const orderId = parseOrderId(request.params.id);
    const input = parseUpdateOrderStatusInput(request.body);
    const store = await resolveAssignedStore(storeManagerId);
    const orders = getOrdersCollection();
    const existingOrder = await orders.findOne({ _id: orderId });

    if (!existingOrder) {
      throw new HttpError(404, "Order not found.");
    }

    if (!existingOrder.storeId.equals(store._id)) {
      throw new HttpError(
        403,
        "You do not have permission to update orders for another store.",
      );
    }

    assertAllowedTransition(existingOrder.orderStatus, input.orderStatus);

    const updatedOrder =
      input.orderStatus === "CANCELLED"
        ? await cancelOrderWithStockRestoration(
            orderId,
            { storeId: store._id },
            existingOrder.orderStatus,
          )
        : await orders.findOneAndUpdate(
            {
              _id: orderId,
              storeId: store._id,
              orderStatus: existingOrder.orderStatus,
            },
            {
              $set: {
                orderStatus: input.orderStatus,
                updatedAt: new Date(),
              },
            },
            { returnDocument: "after" },
          );

    if (!updatedOrder) {
      const latestOrder = await orders.findOne({ _id: orderId });

      if (!latestOrder) {
        throw new HttpError(404, "Order not found.");
      }

      if (!latestOrder.storeId.equals(store._id)) {
        throw new HttpError(
          403,
          "You do not have permission to update orders for another store.",
        );
      }

      throw new HttpError(
        409,
        "Order status changed while updating. Please refresh and try again.",
      );
    }

    response.status(200).json({
      status: "success",
      message: "Order status updated successfully.",
      data: toOrderResponse(updatedOrder),
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
