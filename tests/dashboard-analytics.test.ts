import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";

import dotenv from "dotenv";
import { ObjectId, type Db } from "mongodb";

dotenv.config({ quiet: true });

function resolveDatabaseName(uri: string): string {
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri);

  if (!match?.[1]) {
    return "greenbasket";
  }

  try {
    const name = decodeURIComponent(match[1]).trim();
    return name || "greenbasket";
  } catch {
    return "greenbasket";
  }
}

function withDatabaseName(uri: string, name: string): string {
  const schemeEnd = uri.indexOf("://");
  assert.notEqual(schemeEnd, -1, "MONGODB_URI must use a mongodb scheme.");

  const authorityStart = schemeEnd + 3;
  const slashIndex = uri.indexOf("/", authorityStart);
  const queryIndex = uri.indexOf("?", authorityStart);
  const authorityEnd =
    slashIndex === -1
      ? queryIndex === -1
        ? uri.length
        : queryIndex
      : queryIndex !== -1 && queryIndex < slashIndex
        ? queryIndex
        : slashIndex;
  const prefix = uri.slice(0, authorityEnd);
  const query = queryIndex === -1 ? "" : uri.slice(queryIndex);

  return `${prefix}/${encodeURIComponent(name)}${query}`;
}

const developmentMongodbUri = process.env.MONGODB_URI?.trim();
assert.ok(
  developmentMongodbUri,
  "Missing required environment variable: MONGODB_URI",
);
assert.ok(
  resolveDatabaseName(developmentMongodbUri),
  "Unable to resolve the development database name.",
);

const testDatabaseName = `gbdash_${Date.now().toString(36)}_${process.pid.toString(36)}`;
process.env.MONGODB_URI = withDatabaseName(
  developmentMongodbUri,
  testDatabaseName,
);

const { closeDatabaseConnection, connectToDatabase } = await import(
  "../src/config/db.js"
);
const {
  getAdminOverview,
  getCustomerOverview,
  getStoreManagerOverview,
} = await import("../src/controllers/dashboard.controller.js");

interface HandlerResult {
  statusCode: number;
  body: any;
  error: (Error & { status?: number }) | null;
}

interface AuthUser {
  id: ObjectId;
  role: "ADMIN" | "STORE_MANAGER" | "NORMAL_USER";
}

type DashboardHandler = (
  request: any,
  response: any,
  next: (error?: unknown) => void,
) => Promise<void>;

async function invokeHandler(
  handler: DashboardHandler,
  user?: AuthUser,
  query: Record<string, unknown> = {},
): Promise<HandlerResult> {
  let statusCode = 500;
  let body: any = null;
  let nextError: (Error & { status?: number }) | null = null;

  const request = { query } as any;
  const response = {
    locals: user ? { user } : {},
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as any;

  await handler(request, response, (error?: unknown) => {
    nextError = (error as Error & { status?: number }) ?? new Error("Unknown error");
  });

  return { statusCode, body, error: nextError };
}

function getChart(body: any, title: string): any {
  const chart = body.data.charts.find(
    (panel: { title: string }) => panel.title === title,
  );
  assert.ok(chart, `Missing dashboard chart: ${title}`);
  return chart;
}

function getTrendValue(chart: any, date: Date): number {
  const label = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
  const point = chart.data.find(
    (entry: { label: string }) => entry.label === label,
  );
  assert.ok(point, `Missing chart bucket for ${label}`);
  return point.value;
}

function assertSevenDaySeries(chart: any): void {
  assert.equal(chart.data.length, 7);
  for (const point of chart.data) {
    assert.equal(typeof point.label, "string");
    assert.ok(point.label.length > 0);
    assert.equal(typeof point.value, "number");
    assert.ok(Number.isFinite(point.value));
    assert.ok(point.value >= 0);
  }
}

function assertZeroTrends(body: any): void {
  assert.equal(body.data.charts.length, 2);
  for (const chart of body.data.charts) {
    assertSevenDaySeries(chart);
    assert.ok(chart.data.every((point: { value: number }) => point.value === 0));
  }
}

function utcNoon(offsetDays: number): Date {
  const now = new Date();
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + offsetDays,
      12,
    ),
  );
}

function createOrder(options: {
  storeId: ObjectId;
  storeManagerId: ObjectId;
  customerId: ObjectId;
  orderNumber: string;
  createdAt: Date;
  orderStatus: string;
  paymentStatus: string;
  totalPayable: number;
}) {
  return {
    _id: new ObjectId(),
    orderNumber: options.orderNumber,
    customerId: options.customerId,
    storeId: options.storeId,
    storeManagerId: options.storeManagerId,
    items: [],
    subtotal: options.totalPayable,
    discount: 0,
    deliveryCharge: 0,
    totalPayable: options.totalPayable,
    deliveryInfo: {
      customerName: "Dashboard Analytics Test",
      contactNumber: "+880 1712-345678",
      address: "Temporary dashboard analytics test address",
    },
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: options.paymentStatus,
    orderStatus: options.orderStatus,
    createdAt: options.createdAt,
    updatedAt: options.createdAt,
  };
}

let db: Db;

before(async () => {
  db = await connectToDatabase();
});

beforeEach(async () => {
  await Promise.all([
    db.collection("orders").deleteMany({}),
    db.collection("stores").deleteMany({}),
    db.collection("transactions").deleteMany({}),
  ]);
});

after(async () => {
  try {
    await db.dropDatabase();
  } finally {
    await closeDatabaseConnection();
  }
});

test("dashboard controllers enforce role-based access and reject query overrides", async () => {
  const adminId = new ObjectId();
  const managerId = new ObjectId();
  const customerId = new ObjectId();

  const unauthenticatedAdmin = await invokeHandler(getAdminOverview);
  assert.equal(unauthenticatedAdmin.error?.status, 401);

  const unauthorizedAdmin = await invokeHandler(getAdminOverview, {
    id: customerId,
    role: "NORMAL_USER",
  });
  assert.equal(unauthorizedAdmin.error?.status, 403);

  const unauthenticatedManager = await invokeHandler(getStoreManagerOverview);
  assert.equal(unauthenticatedManager.error?.status, 401);

  const unauthorizedManager = await invokeHandler(getStoreManagerOverview, {
    id: adminId,
    role: "ADMIN",
  });
  assert.equal(unauthorizedManager.error?.status, 403);

  const spoofedManagerQuery = await invokeHandler(
    getStoreManagerOverview,
    { id: managerId, role: "STORE_MANAGER" },
    { storeId: new ObjectId().toHexString() },
  );
  assert.equal(spoofedManagerQuery.error?.status, 400);

  const unauthenticatedCustomer = await invokeHandler(getCustomerOverview);
  assert.equal(unauthenticatedCustomer.error?.status, 401);

  const unauthorizedCustomer = await invokeHandler(getCustomerOverview, {
    id: managerId,
    role: "STORE_MANAGER",
  });
  assert.equal(unauthorizedCustomer.error?.status, 403);

  const spoofedCustomerQuery = await invokeHandler(
    getCustomerOverview,
    { id: customerId, role: "NORMAL_USER" },
    { customerId: new ObjectId().toHexString() },
  );
  assert.equal(spoofedCustomerQuery.error?.status, 400);
});

test("dashboard analytics aggregate real order and sales trends with role and ownership isolation", async () => {
  const adminId = new ObjectId();
  const managerA = new ObjectId();
  const managerB = new ObjectId();
  const customerA = new ObjectId();
  const customerB = new ObjectId();
  const storeA = new ObjectId();
  const storeB = new ObjectId();

  await db.collection("stores").insertMany([
    {
      _id: storeA,
      storeName: "Analytics Store A",
      description: "",
      address: "Test address A",
      contactNumber: "+880 1712-345678",
      storeManagerId: managerA,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      _id: storeB,
      storeName: "Analytics Store B",
      description: "",
      address: "Test address B",
      contactNumber: "+880 1712-345679",
      storeManagerId: managerB,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]);

  const today = utcNoon(0);
  const twoDaysAgo = utcNoon(-2);
  const oldDay = utcNoon(-8);

  await db.collection("orders").insertMany([
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerA,
      orderNumber: "ANALYTICS-A-1",
      createdAt: today,
      orderStatus: "DELIVERED",
      paymentStatus: "PAID",
      totalPayable: 100.1,
    }),
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerA,
      orderNumber: "ANALYTICS-A-2",
      createdAt: today,
      orderStatus: "CONFIRMED",
      paymentStatus: "PAID",
      totalPayable: 50.25,
    }),
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerA,
      orderNumber: "ANALYTICS-A-3",
      createdAt: twoDaysAgo,
      orderStatus: "CANCELLED",
      paymentStatus: "PAID",
      totalPayable: 999.99,
    }),
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerB,
      orderNumber: "ANALYTICS-A-4",
      createdAt: today,
      orderStatus: "PENDING",
      paymentStatus: "PENDING",
      totalPayable: 75,
    }),
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerA,
      orderNumber: "ANALYTICS-A-5",
      createdAt: twoDaysAgo,
      orderStatus: "DELIVERED",
      paymentStatus: "PAID",
      totalPayable: 40,
    }),
    createOrder({
      storeId: storeB,
      storeManagerId: managerB,
      customerId: customerB,
      orderNumber: "ANALYTICS-B-1",
      createdAt: today,
      orderStatus: "DELIVERED",
      paymentStatus: "PAID",
      totalPayable: 200,
    }),
    createOrder({
      storeId: storeA,
      storeManagerId: managerA,
      customerId: customerA,
      orderNumber: "ANALYTICS-A-OLD",
      createdAt: oldDay,
      orderStatus: "DELIVERED",
      paymentStatus: "PAID",
      totalPayable: 500,
    }),
  ]);

  const admin = await invokeHandler(getAdminOverview, {
    id: adminId,
    role: "ADMIN",
  });
  assert.equal(admin.error, null);
  assert.equal(admin.statusCode, 200);
  assert.equal(admin.body.data.totalOrders, 7);
  assert.equal(admin.body.data.totalRevenue, 890.35);
  const adminOrders = getChart(admin.body, "Order Trend");
  const adminSales = getChart(admin.body, "Sales Trend");
  assertSevenDaySeries(adminOrders);
  assertSevenDaySeries(adminSales);
  assert.equal(getTrendValue(adminOrders, today), 4);
  assert.equal(getTrendValue(adminSales, today), 350.35);
  assert.equal(getTrendValue(adminOrders, twoDaysAgo), 2);
  assert.equal(getTrendValue(adminSales, twoDaysAgo), 40);
  assert.equal(
    adminOrders.data.some(
      (point: { label: string }) =>
        point.label ===
        new Intl.DateTimeFormat("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        }).format(oldDay),
    ),
    false,
  );

  const storeManagerA = await invokeHandler(getStoreManagerOverview, {
    id: managerA,
    role: "STORE_MANAGER",
  });
  assert.equal(storeManagerA.error, null);
  assert.equal(storeManagerA.statusCode, 200);
  assert.equal(storeManagerA.body.data.totalOrders, 6);
  assert.equal(storeManagerA.body.data.totalSales, 690.35);
  const storeAOrders = getChart(storeManagerA.body, "Order Trend");
  const storeASales = getChart(storeManagerA.body, "Sales Trend");
  assertSevenDaySeries(storeAOrders);
  assertSevenDaySeries(storeASales);
  assert.equal(getTrendValue(storeAOrders, today), 3);
  assert.equal(getTrendValue(storeASales, today), 150.35);
  assert.equal(getTrendValue(storeAOrders, twoDaysAgo), 2);
  assert.equal(getTrendValue(storeASales, twoDaysAgo), 40);

  const storeManagerB = await invokeHandler(getStoreManagerOverview, {
    id: managerB,
    role: "STORE_MANAGER",
  });
  assert.equal(storeManagerB.error, null);
  assert.equal(storeManagerB.statusCode, 200);
  assert.equal(storeManagerB.body.data.totalOrders, 1);
  assert.equal(storeManagerB.body.data.totalSales, 200);
  assert.equal(
    getTrendValue(getChart(storeManagerB.body, "Order Trend"), today),
    1,
  );
  assert.equal(
    getTrendValue(getChart(storeManagerB.body, "Sales Trend"), today),
    200,
  );
  assert.equal(
    getTrendValue(getChart(storeManagerB.body, "Order Trend"), twoDaysAgo),
    0,
  );

  const customerOverviewA = await invokeHandler(getCustomerOverview, {
    id: customerA,
    role: "NORMAL_USER",
  });
  assert.equal(customerOverviewA.error, null);
  assert.equal(customerOverviewA.statusCode, 200);
  assert.equal(customerOverviewA.body.data.totalOrders, 5);
  const customerAOrders = getChart(customerOverviewA.body, "Order Activity");
  const customerASpending = getChart(
    customerOverviewA.body,
    "Spending Overview",
  );
  assertSevenDaySeries(customerAOrders);
  assertSevenDaySeries(customerASpending);
  assert.equal(getTrendValue(customerAOrders, today), 2);
  assert.equal(getTrendValue(customerASpending, today), 150.35);
  assert.equal(getTrendValue(customerAOrders, twoDaysAgo), 2);
  assert.equal(getTrendValue(customerASpending, twoDaysAgo), 40);

  const customerOverviewB = await invokeHandler(getCustomerOverview, {
    id: customerB,
    role: "NORMAL_USER",
  });
  assert.equal(customerOverviewB.error, null);
  assert.equal(customerOverviewB.statusCode, 200);
  assert.equal(customerOverviewB.body.data.totalOrders, 2);
  assert.equal(
    getTrendValue(getChart(customerOverviewB.body, "Order Activity"), today),
    2,
  );
  assert.equal(
    getTrendValue(
      getChart(customerOverviewB.body, "Spending Overview"),
      today,
    ),
    200,
  );
  assert.equal(
    getTrendValue(
      getChart(customerOverviewB.body, "Spending Overview"),
      twoDaysAgo,
    ),
    0,
  );
});

test("admin sales trend follows the transaction ledger when transaction records exist", async () => {
  const adminId = new ObjectId();
  const customerId = new ObjectId();
  const storeId = new ObjectId();
  const managerId = new ObjectId();
  const today = utcNoon(0);
  const twoDaysAgo = utcNoon(-2);
  const oldDay = utcNoon(-8);

  await db.collection("orders").insertOne(
    createOrder({
      storeId,
      storeManagerId: managerId,
      customerId,
      orderNumber: "ANALYTICS-LEDGER-ORDER",
      createdAt: today,
      orderStatus: "DELIVERED",
      paymentStatus: "PAID",
      totalPayable: 50,
    }),
  );

  const transactionBase = {
    orderId: new ObjectId(),
    customerId,
    paymentMethod: "ONLINE_PAYMENT",
    createdAt: today,
    updatedAt: today,
  };
  await db.collection("transactions").insertMany([
    {
      ...transactionBase,
      _id: new ObjectId(),
      transactionId: "ANALYTICS-TX-1",
      amount: 777.77,
      paymentStatus: "PAID",
      transactionTime: today,
    },
    {
      ...transactionBase,
      _id: new ObjectId(),
      transactionId: "ANALYTICS-TX-2",
      amount: 500,
      paymentStatus: "PENDING",
      transactionTime: today,
    },
    {
      ...transactionBase,
      _id: new ObjectId(),
      transactionId: "ANALYTICS-TX-3",
      amount: 100,
      paymentStatus: "PAID",
      transactionTime: twoDaysAgo,
    },
    {
      ...transactionBase,
      _id: new ObjectId(),
      transactionId: "ANALYTICS-TX-OLD",
      amount: 300,
      paymentStatus: "PAID",
      transactionTime: oldDay,
    },
  ]);

  const admin = await invokeHandler(getAdminOverview, {
    id: adminId,
    role: "ADMIN",
  });
  assert.equal(admin.error, null);
  assert.equal(admin.statusCode, 200);
  assert.equal(admin.body.data.totalRevenue, 1177.77);
  const orderTrend = getChart(admin.body, "Order Trend");
  const salesTrend = getChart(admin.body, "Sales Trend");
  assertSevenDaySeries(orderTrend);
  assertSevenDaySeries(salesTrend);
  assert.equal(getTrendValue(orderTrend, today), 1);
  assert.equal(getTrendValue(salesTrend, today), 777.77);
  assert.equal(getTrendValue(salesTrend, twoDaysAgo), 100);
});

test("dashboard analytics return zero-filled empty trends when no data exists", async () => {
  const adminId = new ObjectId();
  const managerId = new ObjectId();
  const customerId = new ObjectId();
  const storeId = new ObjectId();

  await db.collection("stores").insertOne({
    _id: storeId,
    storeName: "Empty Analytics Store",
    description: "",
    address: "Test address",
    contactNumber: "+880 1712-345678",
    storeManagerId: managerId,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const admin = await invokeHandler(getAdminOverview, {
    id: adminId,
    role: "ADMIN",
  });
  assert.equal(admin.error, null);
  assert.equal(admin.statusCode, 200);
  assertZeroTrends(admin.body);

  const storeManager = await invokeHandler(getStoreManagerOverview, {
    id: managerId,
    role: "STORE_MANAGER",
  });
  assert.equal(storeManager.error, null);
  assert.equal(storeManager.statusCode, 200);
  assertZeroTrends(storeManager.body);

  const customer = await invokeHandler(getCustomerOverview, {
    id: customerId,
    role: "NORMAL_USER",
  });
  assert.equal(customer.error, null);
  assert.equal(customer.statusCode, 200);
  assertZeroTrends(customer.body);
});
