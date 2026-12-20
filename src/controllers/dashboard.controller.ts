import type { RequestHandler, Response } from "express";
import { ObjectId } from "mongodb";

import type { OrderStatus } from "../constants/domain.js";
import {
  getOrdersCollection,
  getProductsCollection,
  getStoresCollection,
} from "../models/index.js";
import type { StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { assertNoQueryParameters } from "../validations/cart.validation.js";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const LOW_STOCK_THRESHOLD = 10;
const RECENT_ORDERS_LIMIT = 5;

interface ProductOverviewStats {
  totalProducts: number;
  availableProducts: number;
  lowStockProducts: number;
  outOfStockProducts: number;
}

interface OrderOverviewStats {
  totalOrders: number;
  pendingOrders: number;
  completedOrders: number;
  totalSales: number;
}

interface ProductStatsAggregation extends ProductOverviewStats {
  _id: null;
}

interface OrderStatsAggregation extends OrderOverviewStats {
  _id: null;
}

interface CustomerOrderStats {
  totalOrders: number;
  pendingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
}

interface CustomerOrderStatsAggregation extends CustomerOrderStats {
  _id: null;
}

interface RecentCustomerOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  total: number;
  createdAt: Date;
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

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

async function getProductStats(
  storeId: ObjectId,
): Promise<ProductOverviewStats> {
  const [stats] = await getProductsCollection()
    .aggregate<ProductStatsAggregation>([
      { $match: { storeId } },
      {
        $group: {
          _id: null,
          totalProducts: { $sum: 1 },
          availableProducts: {
            $sum: {
              $cond: [{ $gt: [{ $ifNull: ["$stockQuantity", 0] }, 0] }, 1, 0],
            },
          },
          lowStockProducts: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: [{ $ifNull: ["$stockQuantity", 0] }, 0] },
                    {
                      $lte: [
                        { $ifNull: ["$stockQuantity", 0] },
                        LOW_STOCK_THRESHOLD,
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          outOfStockProducts: {
            $sum: {
              $cond: [{ $lte: [{ $ifNull: ["$stockQuantity", 0] }, 0] }, 1, 0],
            },
          },
        },
      },
    ])
    .toArray();

  return {
    totalProducts: toFiniteNumber(stats?.totalProducts),
    availableProducts: toFiniteNumber(stats?.availableProducts),
    lowStockProducts: toFiniteNumber(stats?.lowStockProducts),
    outOfStockProducts: toFiniteNumber(stats?.outOfStockProducts),
  };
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
    throw new HttpError(401, "Authentication is required.");
  }

  return userId;
}

async function getCustomerOrderStats(
  customerId: ObjectId,
): Promise<CustomerOrderStats> {
  const [stats] = await getOrdersCollection()
    .aggregate<CustomerOrderStatsAggregation>([
      { $match: { customerId } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "PENDING"] }, 1, 0],
            },
          },
          completedOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "DELIVERED"] }, 1, 0],
            },
          },
          cancelledOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "CANCELLED"] }, 1, 0],
            },
          },
        },
      },
    ])
    .toArray();

  return {
    totalOrders: toFiniteNumber(stats?.totalOrders),
    pendingOrders: toFiniteNumber(stats?.pendingOrders),
    completedOrders: toFiniteNumber(stats?.completedOrders),
    cancelledOrders: toFiniteNumber(stats?.cancelledOrders),
  };
}

async function getRecentCustomerOrders(
  customerId: ObjectId,
): Promise<RecentCustomerOrder[]> {
  const orders = await getOrdersCollection()
    .find({ customerId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(RECENT_ORDERS_LIMIT)
    .toArray();

  return orders.map((order) => ({
    id: order._id.toHexString(),
    orderNumber: order.orderNumber,
    status: order.orderStatus,
    total: roundCurrency(order.totalPayable),
    createdAt: order.createdAt,
  }));
}

async function getOrderStats(storeId: ObjectId): Promise<OrderOverviewStats> {
  const [stats] = await getOrdersCollection()
    .aggregate<OrderStatsAggregation>([
      { $match: { storeId } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "PENDING"] }, 1, 0],
            },
          },
          completedOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "DELIVERED"] }, 1, 0],
            },
          },
          totalSales: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "PAID"] },
                { $ifNull: ["$totalPayable", 0] },
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();

  return {
    totalOrders: toFiniteNumber(stats?.totalOrders),
    pendingOrders: toFiniteNumber(stats?.pendingOrders),
    completedOrders: toFiniteNumber(stats?.completedOrders),
    totalSales: roundCurrency(toFiniteNumber(stats?.totalSales)),
  };
}

export const getStoreManagerOverview: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const storeManagerId = getAuthenticatedStoreManagerId(response);
    const store = await resolveAssignedStore(storeManagerId);
    const [productStats, orderStats] = await Promise.all([
      getProductStats(store._id),
      getOrderStats(store._id),
    ]);

    response.status(200).json({
      status: "success",
      data: {
        ...productStats,
        ...orderStats,
      },
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getCustomerOverview: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    const customerId = getAuthenticatedCustomerId(response);
    const [orderStats, recentOrders] = await Promise.all([
      getCustomerOrderStats(customerId),
      getRecentCustomerOrders(customerId),
    ]);

    response.status(200).json({
      status: "success",
      data: {
        ...orderStats,
        recentOrdersCount: recentOrders.length,
        recentOrders,
      },
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
