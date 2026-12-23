import assert from "node:assert/strict";
import test from "node:test";
import type { Server } from "node:http";

import dotenv from "dotenv";
import { MongoClient, ObjectId, type Db } from "mongodb";

import type { PaymentMethod, PaymentStatus } from "../src/constants/domain.js";

const RUN_ID = `${Date.now()}`;
const PASSWORD = "TestPass123";
const TEST_PREFIX = `admintransactions-${RUN_ID}`;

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
const developmentDatabaseName = resolveDatabaseName(developmentMongodbUri);
const testDatabaseName = `greenbasket_test_admin_${Date.now().toString(36)}_${process.pid.toString(36)}`;
process.env.MONGODB_URI = withDatabaseName(
  developmentMongodbUri,
  testDatabaseName,
);

const { app } = await import("../src/app.js");
const { env } = await import("../src/config/env.js");
const {
  closeDatabaseConnection,
  connectToDatabase,
} = await import("../src/config/db.js");
const { initializeDatabaseCollections } = await import("../src/models/index.js");

let db: Db;
let devClient: MongoClient | null = null;
let devDb: Db | null = null;
let server: Server;
let apiBase = "";

const createdUserIds: ObjectId[] = [];
const createdUserEmails: string[] = [];
const createdOrderIds: ObjectId[] = [];
const createdTransactionIds: string[] = [];

interface AuthAccount {
  id: ObjectId;
  email: string;
  cookie: string;
}

interface ApiResult {
  status: number;
  body: any;
  text: string;
}

function getCookieHeader(response: Response): string {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const rawCookies =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [response.headers.get("set-cookie")].filter(
          (value): value is string => Boolean(value),
        );

  return rawCookies
    .map((cookie) => cookie.split(";")[0]?.trim())
    .filter((cookie): cookie is string => Boolean(cookie))
    .join("; ");
}

async function createAuthAccount(
  label: string,
  role: "NORMAL_USER" | "STORE_MANAGER",
): Promise<AuthAccount> {
  const email = `${TEST_PREFIX}-${label}@example.com`;
  createdUserEmails.push(email);
  const origin = new URL(env.authServerUrl).origin;
  const signUpResponse = await fetch(
    `${env.authServerUrl}/api/auth/sign-up/email`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify({
        name: `Admin Transactions Test ${label}`,
        email,
        password: PASSWORD,
        role,
      }),
    },
  );

  assert.ok(
    signUpResponse.ok,
    `Sign-up failed for ${label}: ${signUpResponse.status} ${await signUpResponse.text()}`,
  );

  let cookie = getCookieHeader(signUpResponse);

  if (!cookie) {
    const signInResponse = await fetch(
      `${env.authServerUrl}/api/auth/sign-in/email`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
        },
        body: JSON.stringify({ email, password: PASSWORD }),
      },
    );

    assert.ok(
      signInResponse.ok,
      `Sign-in failed for ${label}: ${signInResponse.status} ${await signInResponse.text()}`,
    );
    cookie = getCookieHeader(signInResponse);
  }

  assert.ok(cookie, `No session cookie returned for ${label}`);
  assert.ok(devDb, "Development database connection is not initialized.");

  const user = await devDb
    .collection("user")
    .findOne<Record<string, unknown> & { _id: ObjectId }>({ email });
  assert.ok(user, `User document missing for ${label}`);
  createdUserIds.push(user._id);
  await db.collection("user").insertOne({ ...user });

  return { id: user._id, email, cookie };
}

async function apiRequest(
  method: string,
  path: string,
  options: { cookie?: string } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.Cookie = options.cookie;

  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers,
  });
  const text = await response.text();
  let body: any = null;

  try {
    body = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  return { status: response.status, body, text };
}

async function seedOrder(options: {
  orderNumber: string;
  customerId: ObjectId;
  customerName: string;
}): Promise<ObjectId> {
  const now = new Date();
  const _id = new ObjectId();
  await db.collection("orders").insertOne({
    _id,
    orderNumber: options.orderNumber,
    customerId: options.customerId,
    storeId: new ObjectId(),
    storeManagerId: new ObjectId(),
    items: [],
    subtotal: 0,
    discount: 0,
    deliveryCharge: 0,
    totalPayable: 0,
    deliveryInfo: {
      customerName: options.customerName,
      contactNumber: "+880 1712-345678",
      address: "Temporary admin transactions test address",
    },
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: "PENDING",
    orderStatus: "PENDING",
    createdAt: now,
    updatedAt: now,
  });
  createdOrderIds.push(_id);
  return _id;
}

async function seedTransaction(options: {
  transactionId: string;
  orderId: ObjectId;
  customerId: ObjectId;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionTime: Date;
}): Promise<ObjectId> {
  const _id = new ObjectId();
  await db.collection("transactions").insertOne({
    _id,
    transactionId: options.transactionId,
    orderId: options.orderId,
    customerId: options.customerId,
    amount: options.amount,
    paymentMethod: options.paymentMethod,
    paymentStatus: options.paymentStatus,
    transactionTime: options.transactionTime,
    createdAt: options.transactionTime,
    updatedAt: options.transactionTime,
  });
  createdTransactionIds.push(options.transactionId);
  return _id;
}

async function snapshotCounts(): Promise<Record<string, number>> {
  const names = [
    "user",
    "session",
    "account",
    "verification",
    "stores",
    "products",
    "carts",
    "orders",
    "transactions",
  ];
  const counts: Record<string, number> = {};
  for (const name of names) {
    counts[name] = await db.collection(name).countDocuments();
  }
  return counts;
}

async function cleanupTestRecords(): Promise<void> {
  if (!db) return;

  await db.collection("transactions").deleteMany({
    $or: [
      { transactionId: { $in: createdTransactionIds } },
      { customerId: { $in: createdUserIds } },
    ],
  });
  await db.collection("orders").deleteMany({
    $or: [
      { _id: { $in: createdOrderIds } },
      { customerId: { $in: createdUserIds } },
    ],
  });
  await db
    .collection("session")
    .deleteMany({ userId: { $in: createdUserIds } });
  await db
    .collection("account")
    .deleteMany({ userId: { $in: createdUserIds } });
  await db.collection("user").deleteMany({ _id: { $in: createdUserIds } });
  await db.collection("verification").deleteMany({
    $or: [
      { identifier: { $regex: `^${TEST_PREFIX}` } },
      { value: { $regex: `^${TEST_PREFIX}` } },
    ],
  });
}

async function cleanupDevAuthRecords(): Promise<void> {
  if (!devDb) return;

  const devUsers = await devDb
    .collection<{ _id: ObjectId }>("user")
    .find(
      {
        $or: [
          { _id: { $in: createdUserIds } },
          { email: { $in: createdUserEmails } },
        ],
      },
      { projection: { _id: 1 } },
    )
    .toArray();
  const userIds = [
    ...new Set([
      ...createdUserIds,
      ...devUsers.map((user) => user._id),
    ]),
  ];

  await devDb.collection("session").deleteMany({ userId: { $in: userIds } });
  await devDb.collection("account").deleteMany({ userId: { $in: userIds } });
  await devDb.collection("user").deleteMany({
    $or: [
      { _id: { $in: userIds } },
      { email: { $in: createdUserEmails } },
    ],
  });
  await devDb.collection("verification").deleteMany({
    $or: [
      { identifier: { $in: createdUserEmails } },
      { identifier: { $regex: `^${TEST_PREFIX}` } },
      { value: { $regex: `^${TEST_PREFIX}` } },
    ],
  });
}

test("admin manage transactions APIs", async (t) => {
  let baselineCounts: Record<string, number> | null = null;
  let cleanupError: unknown;

  try {
    devClient = new MongoClient(developmentMongodbUri, {
      appName: "greenbasket-server-admin-transactions-test",
      connectTimeoutMS: 10_000,
      serverSelectionTimeoutMS: 10_000,
    });
    await devClient.connect();
    devDb = devClient.db(developmentDatabaseName);

    db = await connectToDatabase();
    await initializeDatabaseCollections(db);
    baselineCounts = await snapshotCounts();

    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    assert.ok(address && typeof address === "object");
    apiBase = `http://127.0.0.1:${address.port}/api`;

    const admin = await createAuthAccount("admin", "NORMAL_USER");
    await db
      .collection("user")
      .updateOne({ _id: admin.id }, { $set: { role: "ADMIN" } });
    const customer = await createAuthAccount("customer", "NORMAL_USER");
    const manager = await createAuthAccount("manager", "STORE_MANAGER");

    await db
      .collection("user")
      .updateOne(
        { _id: customer.id },
        { $set: { name: "Transaction Test Customer" } },
      );

    await t.test("role-based access is enforced on all transaction routes", async () => {
      for (const path of [
        "/admin/transactions",
        `/admin/transactions/missing-${TEST_PREFIX}`,
      ]) {
        const unauthenticated = await apiRequest("GET", path);
        assert.equal(unauthenticated.status, 401, unauthenticated.text);
        assert.equal(unauthenticated.body.status, "error");

        for (const cookie of [customer.cookie, manager.cookie]) {
          const forbidden = await apiRequest("GET", path, { cookie });
          assert.equal(forbidden.status, 403, forbidden.text);
          assert.equal(forbidden.body.status, "error");
        }
      }
    });

    await t.test("empty transaction collection returns an empty page", async () => {
      if (baselineCounts.transactions !== 0) {
        return;
      }

      const result = await apiRequest("GET", "/admin/transactions", {
        cookie: admin.cookie,
      });
      assert.equal(result.status, 200, result.text);
      assert.equal(result.body.status, "success");
      assert.deepEqual(result.body.pagination, {
        total: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      });
      assert.deepEqual(result.body.data, []);
    });

    const order1 = await seedOrder({
      orderNumber: `${TEST_PREFIX}-ORD-1`,
      customerId: customer.id,
      customerName: "Order Snapshot Name",
    });
    const order2 = await seedOrder({
      orderNumber: `${TEST_PREFIX}-ORD-2`,
      customerId: customer.id,
      customerName: "Order Snapshot Name Two",
    });

    const baseTime = new Date("2026-12-01T00:00:00.000Z").getTime();
    const transactionSeeds: Array<{
      transactionId: string;
      orderId: ObjectId;
      amount: number;
      paymentMethod: PaymentMethod;
      paymentStatus: PaymentStatus;
      transactionTime: Date;
    }> = [
      {
        transactionId: `${TEST_PREFIX}-TXN-1`,
        orderId: order1,
        amount: 100,
        paymentMethod: "CASH_ON_DELIVERY",
        paymentStatus: "PENDING",
        transactionTime: new Date(baseTime + 1_000),
      },
      {
        transactionId: `${TEST_PREFIX}-TXN-2`,
        orderId: order1,
        amount: 250.5,
        paymentMethod: "ONLINE_PAYMENT",
        paymentStatus: "PAID",
        transactionTime: new Date(baseTime + 2_000),
      },
      {
        transactionId: `${TEST_PREFIX}-TXN-3`,
        orderId: order2,
        amount: 75,
        paymentMethod: "ONLINE_PAYMENT",
        paymentStatus: "FAILED",
        transactionTime: new Date(baseTime + 3_000),
      },
      {
        transactionId: `${TEST_PREFIX}-TXN-4`,
        orderId: order2,
        amount: 180,
        paymentMethod: "ONLINE_PAYMENT",
        paymentStatus: "REFUNDED",
        transactionTime: new Date(baseTime + 4_000),
      },
      {
        transactionId: `${TEST_PREFIX}-TXN-5`,
        orderId: order2,
        amount: 420,
        paymentMethod: "CASH_ON_DELIVERY",
        paymentStatus: "PAID",
        transactionTime: new Date(baseTime + 5_000),
      },
    ];

    for (const seed of transactionSeeds) {
      await seedTransaction({
        ...seed,
        customerId: customer.id,
      });
    }

    const transactionsBefore = await db
      .collection("transactions")
      .find({ transactionId: { $in: createdTransactionIds } })
      .sort({ transactionId: 1 })
      .toArray();

    await t.test("lists transactions with pagination and joined display fields", async () => {
      const firstPage = await apiRequest(
        "GET",
        "/admin/transactions?page=1&limit=2",
        { cookie: admin.cookie },
      );
      assert.equal(firstPage.status, 200, firstPage.text);
      assert.equal(firstPage.body.status, "success");
      assert.deepEqual(firstPage.body.pagination, {
        total: 5,
        page: 1,
        limit: 2,
        totalPages: 3,
      });
      assert.equal(firstPage.body.data.length, 2);
      assert.deepEqual(
        firstPage.body.data.map((item: any) => item.transactionId),
        [`${TEST_PREFIX}-TXN-5`, `${TEST_PREFIX}-TXN-4`],
      );

      const newest = firstPage.body.data[0];
      assert.equal(newest.orderId, order2.toHexString());
      assert.equal(newest.orderNumber, `${TEST_PREFIX}-ORD-2`);
      assert.equal(newest.customerId, customer.id.toHexString());
      assert.equal(newest.customerName, "Transaction Test Customer");
      assert.equal(newest.customerEmail, customer.email);
      assert.equal(newest.amount, 420);
      assert.equal(newest.paymentMethod, "CASH_ON_DELIVERY");
      assert.equal(newest.paymentStatus, "PAID");
      assert.equal(newest.transactionTime, "2026-12-01T00:00:05.000Z");
      assert.ok(newest._id);
      assert.ok(newest.createdAt);
      assert.ok(newest.updatedAt);

      const secondPage = await apiRequest(
        "GET",
        "/admin/transactions?page=2&limit=2",
        { cookie: admin.cookie },
      );
      assert.equal(secondPage.status, 200, secondPage.text);
      assert.deepEqual(
        secondPage.body.data.map((item: any) => item.transactionId),
        [`${TEST_PREFIX}-TXN-3`, `${TEST_PREFIX}-TXN-2`],
      );
      assert.equal(secondPage.body.data[1].orderNumber, `${TEST_PREFIX}-ORD-1`);
      assert.equal(secondPage.body.data[1].amount, 250.5);

      const thirdPage = await apiRequest(
        "GET",
        "/admin/transactions?page=3&limit=2",
        { cookie: admin.cookie },
      );
      assert.equal(thirdPage.status, 200, thirdPage.text);
      assert.deepEqual(
        thirdPage.body.data.map((item: any) => item.transactionId),
        [`${TEST_PREFIX}-TXN-1`],
      );

      const outOfRange = await apiRequest(
        "GET",
        "/admin/transactions?page=4&limit=2",
        { cookie: admin.cookie },
      );
      assert.equal(outOfRange.status, 200, outOfRange.text);
      assert.deepEqual(outOfRange.body.pagination, {
        total: 5,
        page: 4,
        limit: 2,
        totalPages: 3,
      });
      assert.deepEqual(outOfRange.body.data, []);
    });

    await t.test("filters by every payment status", async () => {
      for (const status of ["PENDING", "PAID", "FAILED", "REFUNDED"] as const) {
        const expected = transactionSeeds.filter(
          (seed) => seed.paymentStatus === status,
        );
        const result = await apiRequest(
          "GET",
          `/admin/transactions?paymentStatus=${status}`,
          { cookie: admin.cookie },
        );
        assert.equal(result.status, 200, result.text);
        assert.equal(result.body.pagination.total, expected.length);
        assert.equal(result.body.data.length, expected.length);
        assert.ok(
          result.body.data.every(
            (item: any) => item.paymentStatus === status,
          ),
        );
        assert.deepEqual(
          result.body.data.map((item: any) => item.transactionId).sort(),
          expected.map((seed) => seed.transactionId).sort(),
        );
      }

      const paidPage = await apiRequest(
        "GET",
        "/admin/transactions?paymentStatus=PAID&page=2&limit=1",
        { cookie: admin.cookie },
      );
      assert.equal(paidPage.status, 200, paidPage.text);
      assert.deepEqual(paidPage.body.pagination, {
        total: 2,
        page: 2,
        limit: 1,
        totalPages: 2,
      });
      assert.deepEqual(
        paidPage.body.data.map((item: any) => item.transactionId),
        [`${TEST_PREFIX}-TXN-2`],
      );
    });

    await t.test("rejects invalid list queries", async () => {
      for (const query of [
        "page=0",
        "page=abc",
        "page=1.5",
        "limit=0",
        "limit=101",
        "limit=abc",
        "paymentStatus=UNKNOWN",
        "paymentStatus=paid",
        "customerId=spoofed",
        "page=1&page=2",
      ]) {
        const result = await apiRequest(
          "GET",
          `/admin/transactions?${query}`,
          { cookie: admin.cookie },
        );
        assert.equal(result.status, 400, `${query}: ${result.text}`);
        assert.equal(result.body.status, "error");
      }
    });

    await t.test("returns transaction detail and handles invalid or missing IDs", async () => {
      const detail = await apiRequest(
        "GET",
        `/admin/transactions/${encodeURIComponent(`${TEST_PREFIX}-TXN-2`)}`,
        { cookie: admin.cookie },
      );
      assert.equal(detail.status, 200, detail.text);
      assert.equal(detail.body.status, "success");
      assert.equal(detail.body.data.transactionId, `${TEST_PREFIX}-TXN-2`);
      assert.equal(detail.body.data.orderNumber, `${TEST_PREFIX}-ORD-1`);
      assert.equal(detail.body.data.customerName, "Transaction Test Customer");
      assert.equal(detail.body.data.customerEmail, customer.email);
      assert.equal(detail.body.data.amount, 250.5);
      assert.equal(detail.body.data.paymentStatus, "PAID");
      assert.equal(detail.body.data.paymentMethod, "ONLINE_PAYMENT");
      assert.equal(
        detail.body.data.transactionTime,
        "2026-12-01T00:00:02.000Z",
      );

      const detailWithQuery = await apiRequest(
        "GET",
        `/admin/transactions/${encodeURIComponent(`${TEST_PREFIX}-TXN-2`)}?foo=bar`,
        { cookie: admin.cookie },
      );
      assert.equal(detailWithQuery.status, 400, detailWithQuery.text);

      for (const invalidId of [
        "%20",
        "a".repeat(201),
        `${TEST_PREFIX}-TXN-2%09trailing`,
      ]) {
        const invalid = await apiRequest(
          "GET",
          `/admin/transactions/${invalidId}`,
          { cookie: admin.cookie },
        );
        assert.equal(invalid.status, 400, `${invalidId}: ${invalid.text}`);
        assert.equal(invalid.body.status, "error");
      }

      const missing = await apiRequest(
        "GET",
        `/admin/transactions/${encodeURIComponent(`${TEST_PREFIX}-DOES-NOT-EXIST`)}`,
        { cookie: admin.cookie },
      );
      assert.equal(missing.status, 404, missing.text);
      assert.equal(missing.body.status, "error");
      assert.equal(missing.body.message, "Transaction not found.");
    });

    await t.test("transaction data remains read-only", async () => {
      const transactionsAfter = await db
        .collection("transactions")
        .find({ transactionId: { $in: createdTransactionIds } })
        .sort({ transactionId: 1 })
        .toArray();
      assert.deepEqual(transactionsAfter, transactionsBefore);
    });
  } finally {
    try {
      if (db && baselineCounts) {
        await cleanupTestRecords();
        const finalCounts = await snapshotCounts();
        assert.deepEqual(finalCounts, baselineCounts);
      }
    } catch (error) {
      cleanupError = error;
    }

    try {
      await cleanupDevAuthRecords();
    } catch (error) {
      cleanupError ??= error;
    }

    try {
      if (server) {
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        });
      }
    } catch (error) {
      cleanupError ??= error;
    }

    try {
      if (db) {
        await db.dropDatabase();
      }
    } catch (error) {
      cleanupError ??= error;
    }

    try {
      await closeDatabaseConnection();
    } catch (error) {
      cleanupError ??= error;
    }

    try {
      if (devClient) {
        await devClient.close();
      }
    } catch (error) {
      cleanupError ??= error;
    }

    if (cleanupError) {
      throw cleanupError;
    }
  }
});
