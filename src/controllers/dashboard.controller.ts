import type { RequestHandler, Response } from "express";
import { ObjectId, type Filter } from "mongodb";

import { getDb } from "../config/db.js";
import type { OrderStatus } from "../constants/domain.js";
import {
  getOrdersCollection,
  getProductsCollection,
  getStoresCollection,
  getTransactionsCollection,
} from "../models/index.js";
import type { Order } from "../types/order.types.js";
import type { StoreDocument } from "../types/store.types.js";
import { HttpError, mapMongoError } from "../utils/http-error.js";
import { assertNoQueryParameters } from "../validations/cart.validation.js";

const AUTH_USER_COLLECTION = "user";
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const LOW_STOCK_THRESHOLD = 10;
const RECENT_ORDERS_LIMIT = 5;
const TREND_DAYS = 7;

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

interface DashboardChartPoint {
  label: string;
  value: number;
}

interface DashboardChartPanel {
  title: string;
  description: string;
  data: DashboardChartPoint[];
}

interface TrendWindow {
  start: Date;
  endExclusive: Date;
  dayKeys: string[];
}

interface OrderTrendValues {
  orders: number;
  sales: number;
}

interface OrderTrendBucket {
  _id: string;
  orders: number;
  sales: number;
}

interface TransactionSalesBucket {
  _id: string;
  sales: number;
}

interface AuthUserDocument {
  role?: string | null;
}

interface RoleAggregation {
  _id: string;
  count: number;
}

interface AdminOrderStats {
  totalOrders: number;
  pendingOrders: number;
  deliveredOrders: number;
  paidOrderRevenue: number;
}

interface AdminOrderStatsAggregation extends AdminOrderStats {
  _id: null;
}

interface TransactionRevenueStats {
  totalTransactions: number;
  totalRevenue: number;
}

interface TransactionRevenueAggregation extends TransactionRevenueStats {
  _id: null;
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

const TREND_DAY_LABEL_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function createTrendWindow(now: Date = new Date()): TrendWindow {
  const endExclusive = startOfUtcDay(now);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const start = new Date(endExclusive);
  start.setUTCDate(start.getUTCDate() - TREND_DAYS);

  const dayKeys: string[] = [];
  for (let offset = 0; offset < TREND_DAYS; offset += 1) {
    const day = new Date(start);
    day.setUTCDate(day.getUTCDate() + offset);
    dayKeys.push(day.toISOString().slice(0, 10));
  }

  return { start, endExclusive, dayKeys };
}

function getTrendDayLabel(dayKey: string): string {
  return TREND_DAY_LABEL_FORMATTER.format(
    new Date(`${dayKey}T00:00:00.000Z`),
  );
}

function createOrderTrendSeries(
  dayKeys: readonly string[],
  buckets: ReadonlyMap<string, OrderTrendValues>,
): DashboardChartPoint[] {
  return dayKeys.map((dayKey) => ({
    label: getTrendDayLabel(dayKey),
    value: toFiniteNumber(buckets.get(dayKey)?.orders),
  }));
}

function createSalesTrendSeries(
  dayKeys: readonly string[],
  getSales: (dayKey: string) => number,
): DashboardChartPoint[] {
  return dayKeys.map((dayKey) => ({
    label: getTrendDayLabel(dayKey),
    value: roundCurrency(toFiniteNumber(getSales(dayKey))),
  }));
}

function createChartPanel(
  title: string,
  description: string,
  data: DashboardChartPoint[],
): DashboardChartPanel {
  return { title, description, data };
}

async function getOrderTrendBuckets(
  scope: { storeId?: ObjectId; customerId?: ObjectId },
  window: TrendWindow,
): Promise<Map<string, OrderTrendValues>> {
  const match: Filter<Order> = {
    createdAt: { $gte: window.start, $lt: window.endExclusive },
  };

  if (scope.storeId) {
    match.storeId = scope.storeId;
  }

  if (scope.customerId) {
    match.customerId = scope.customerId;
  }

  const buckets = await getOrdersCollection()
    .aggregate<OrderTrendBucket>([
      { $match: match },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$createdAt",
              timezone: "UTC",
            },
          },
          orders: { $sum: 1 },
          sales: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$paymentStatus", "PAID"] },
                    { $ne: ["$orderStatus", "CANCELLED"] },
                  ],
                },
                { $ifNull: ["$totalPayable", 0] },
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();

  const valuesByDay = new Map<string, OrderTrendValues>();
  for (const bucket of buckets) {
    if (typeof bucket._id !== "string") {
      continue;
    }

    valuesByDay.set(bucket._id, {
      orders: toFiniteNumber(bucket.orders),
      sales: toFiniteNumber(bucket.sales),
    });
  }

  return valuesByDay;
}

async function getTransactionSalesBuckets(
  window: TrendWindow,
): Promise<Map<string, number>> {
  const buckets = await getTransactionsCollection()
    .aggregate<TransactionSalesBucket>([
      {
        $match: {
          paymentStatus: "PAID",
          transactionTime: {
            $gte: window.start,
            $lt: window.endExclusive,
          },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$transactionTime",
              timezone: "UTC",
            },
          },
          sales: { $sum: { $ifNull: ["$amount", 0] } },
        },
      },
    ])
    .toArray();

  const valuesByDay = new Map<string, number>();
  for (const bucket of buckets) {
    if (typeof bucket._id !== "string") {
      continue;
    }

    valuesByDay.set(bucket._id, toFiniteNumber(bucket.sales));
  }

  return valuesByDay;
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

function assertAuthenticatedAdmin(response: Response): void {
  const user = response.locals.user as
    | { role?: unknown }
    | undefined;

  if (!user) {
    throw new HttpError(401, "Authentication is required.");
  }

  if (user.role !== "ADMIN") {
    throw new HttpError(403, "Admin access is required.");
  }
}

async function getRoleCounts(): Promise<{
  totalCustomers: number;
  totalStoreManagers: number;
}> {
  const roleStats = await getDb()
    .collection<AuthUserDocument>(AUTH_USER_COLLECTION)
    .aggregate<RoleAggregation>([
      { $match: { role: { $in: ["NORMAL_USER", "STORE_MANAGER"] } } },
      { $group: { _id: "$role", count: { $sum: 1 } } },
    ])
    .toArray();

  let totalCustomers = 0;
  let totalStoreManagers = 0;

  for (const stat of roleStats) {
    if (stat._id === "NORMAL_USER") {
      totalCustomers = toFiniteNumber(stat.count);
    } else if (stat._id === "STORE_MANAGER") {
      totalStoreManagers = toFiniteNumber(stat.count);
    }
  }

  return { totalCustomers, totalStoreManagers };
}

async function getAdminOrderStats(): Promise<AdminOrderStats> {
  const [stats] = await getOrdersCollection()
    .aggregate<AdminOrderStatsAggregation>([
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          pendingOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "PENDING"] }, 1, 0],
            },
          },
          deliveredOrders: {
            $sum: {
              $cond: [{ $eq: ["$orderStatus", "DELIVERED"] }, 1, 0],
            },
          },
          paidOrderRevenue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$paymentStatus", "PAID"] },
                    { $ne: ["$orderStatus", "CANCELLED"] },
                  ],
                },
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
    deliveredOrders: toFiniteNumber(stats?.deliveredOrders),
    paidOrderRevenue: toFiniteNumber(stats?.paidOrderRevenue),
  };
}

async function getTransactionRevenueStats(): Promise<TransactionRevenueStats> {
  const [stats] = await getTransactionsCollection()
    .aggregate<TransactionRevenueAggregation>([
      {
        $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          totalRevenue: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "PAID"] },
                { $ifNull: ["$amount", 0] },
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();

  return {
    totalTransactions: toFiniteNumber(stats?.totalTransactions),
    totalRevenue: toFiniteNumber(stats?.totalRevenue),
  };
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
                {
                  $and: [
                    { $eq: ["$paymentStatus", "PAID"] },
                    { $ne: ["$orderStatus", "CANCELLED"] },
                  ],
                },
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
    const trendWindow = createTrendWindow();
    const [productStats, orderStats, orderTrendBuckets] = await Promise.all([
      getProductStats(store._id),
      getOrderStats(store._id),
      getOrderTrendBuckets({ storeId: store._id }, trendWindow),
    ]);
    const charts: DashboardChartPanel[] = [
      createChartPanel(
        "Order Trend",
        "Daily order volume for your assigned store over the last 7 days.",
        createOrderTrendSeries(trendWindow.dayKeys, orderTrendBuckets),
      ),
      createChartPanel(
        "Sales Trend",
        "Daily paid sales for your assigned store over the last 7 days.",
        createSalesTrendSeries(
          trendWindow.dayKeys,
          (dayKey) => orderTrendBuckets.get(dayKey)?.sales ?? 0,
        ),
      ),
    ];

    response.status(200).json({
      status: "success",
      data: {
        ...productStats,
        ...orderStats,
        charts,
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
    const trendWindow = createTrendWindow();
    const [orderStats, recentOrders, orderTrendBuckets] = await Promise.all([
      getCustomerOrderStats(customerId),
      getRecentCustomerOrders(customerId),
      getOrderTrendBuckets({ customerId }, trendWindow),
    ]);
    const charts: DashboardChartPanel[] = [
      createChartPanel(
        "Order Activity",
        "Your daily order activity over the last 7 days.",
        createOrderTrendSeries(trendWindow.dayKeys, orderTrendBuckets),
      ),
      createChartPanel(
        "Spending Overview",
        "Your daily paid spending over the last 7 days.",
        createSalesTrendSeries(
          trendWindow.dayKeys,
          (dayKey) => orderTrendBuckets.get(dayKey)?.sales ?? 0,
        ),
      ),
    ];

    response.status(200).json({
      status: "success",
      data: {
        ...orderStats,
        recentOrdersCount: recentOrders.length,
        recentOrders,
        charts,
      },
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};

export const getAdminOverview: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    assertNoQueryParameters(request.query);
    assertAuthenticatedAdmin(response);

    const trendWindow = createTrendWindow();
    const [
      roleCounts,
      totalStores,
      totalProducts,
      orderStats,
      transactionStats,
      orderTrendBuckets,
    ] = await Promise.all([
      getRoleCounts(),
      getStoresCollection().countDocuments(),
      getProductsCollection().countDocuments(),
      getAdminOrderStats(),
      getTransactionRevenueStats(),
      getOrderTrendBuckets({}, trendWindow),
    ]);

    // Transactions are the payment ledger when present. Until payment
    // integration writes transaction records, fall back to successful orders.
    const usesTransactionLedger = transactionStats.totalTransactions > 0;
    const totalRevenue = usesTransactionLedger
      ? transactionStats.totalRevenue
      : orderStats.paidOrderRevenue;
    const transactionSalesBuckets = usesTransactionLedger
      ? await getTransactionSalesBuckets(trendWindow)
      : null;
    const salesTrendData = transactionSalesBuckets
      ? createSalesTrendSeries(
          trendWindow.dayKeys,
          (dayKey) => transactionSalesBuckets.get(dayKey) ?? 0,
        )
      : createSalesTrendSeries(
          trendWindow.dayKeys,
          (dayKey) => orderTrendBuckets.get(dayKey)?.sales ?? 0,
        );
    const charts: DashboardChartPanel[] = [
      createChartPanel(
        "Order Trend",
        "Daily marketplace order volume over the last 7 days.",
        createOrderTrendSeries(trendWindow.dayKeys, orderTrendBuckets),
      ),
      createChartPanel(
        "Sales Trend",
        "Daily paid marketplace sales over the last 7 days.",
        salesTrendData,
      ),
    ];

    response.status(200).json({
      status: "success",
      data: {
        totalCustomers: roleCounts.totalCustomers,
        totalStoreManagers: roleCounts.totalStoreManagers,
        totalStores: toFiniteNumber(totalStores),
        totalProducts: toFiniteNumber(totalProducts),
        totalOrders: orderStats.totalOrders,
        pendingOrders: orderStats.pendingOrders,
        deliveredOrders: orderStats.deliveredOrders,
        totalRevenue: roundCurrency(totalRevenue),
        charts,
      },
    });
  } catch (error) {
    next(mapMongoError(error));
  }
};
